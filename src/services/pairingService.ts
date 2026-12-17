import {
  derivePairingSharedAesKey,
  generatePairingEphemeralKeyPair,
} from '../crypto/e2eeCore';
import { getOrCreateDeviceMeta } from '../storage/db';
import { getCurrentSession } from './authService';
import { getSupabaseClient } from './supabaseClient';

export interface PairingSessionView {
  id: string;
  challengeNonce: string;
  qrPayload: string;
  expiresAt: string;
  fingerprintCode: string | null;
  confirmedByInitiator: boolean;
  confirmedByResponder: boolean;
  consumed: boolean;
}

/**
 * Generates an authenticated QR Device Pairing session.
 * SECURITY: QR payload contains ONLY { v, sid, n } — zero encryption keys,
 * zero passphrases, and zero auth tokens are ever placed in the QR or URL.
 */
export async function createInitiatorPairingSession(): Promise<{
  session: PairingSessionView;
  ephemeralPrivateKey: CryptoKey;
}> {
  const client = getSupabaseClient();
  const authSession = await getCurrentSession();
  if (!client || !authSession) {
    throw new Error('Sign in to your account before pairing another device.');
  }

  const deviceMeta = await getOrCreateDeviceMeta();
  const { publicKeyJwk, privateKey } = await generatePairingEphemeralKeyPair();
  const id = crypto.randomUUID();
  const challengeNonce = crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
  const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();

  const { error } = await client.from('pairing_sessions').insert({
    id,
    user_id: authSession.user.id,
    initiator_device_id: deviceMeta.deviceId,
    initiator_public_key: JSON.stringify(publicKeyJwk),
    challenge_nonce: challengeNonce,
    expires_at: expiresAt,
  });

  if (error) throw error;

  const qrPayload = JSON.stringify({ v: 1, sid: id, n: challengeNonce });
  return {
    session: {
      id,
      challengeNonce,
      qrPayload,
      expiresAt,
      fingerprintCode: null,
      confirmedByInitiator: false,
      confirmedByResponder: false,
      consumed: false,
    },
    ephemeralPrivateKey: privateKey,
  };
}

export async function joinPairingSessionAsResponder(
  rawQrOrCode: string,
): Promise<{ session: PairingSessionView; fingerprintCode: string }> {
  const client = getSupabaseClient();
  const authSession = await getCurrentSession();
  if (!client || !authSession) {
    throw new Error('Sign in with the same account on this device before pairing.');
  }

  let sid = '';
  let nonce = '';
  try {
    const parsed = JSON.parse(rawQrOrCode.trim()) as { v?: number; sid?: string; n?: string };
    sid = parsed.sid ?? '';
    nonce = parsed.n ?? '';
  } catch {
    const parts = rawQrOrCode.trim().split(':');
    if (parts.length === 2) {
      sid = parts[0].trim();
      nonce = parts[1].trim().toUpperCase();
    }
  }

  if (!sid || !nonce) {
    throw new Error('Enter a valid pairing code or scan QR payload (sessionId:nonce).');
  }

  const { data: row, error } = await client
    .from('pairing_sessions')
    .select('*')
    .eq('id', sid)
    .eq('user_id', authSession.user.id)
    .maybeSingle();

  if (error || !row) throw new Error('Pairing session not found for this account.');
  if (row.consumed) throw new Error('This pairing session has already been used (replay rejected).');
  if (new Date(row.expires_at).getTime() < Date.now()) {
    throw new Error('This pairing session has expired.');
  }
  if (row.challenge_nonce !== nonce) {
    throw new Error('Pairing verification nonce mismatch.');
  }

  const deviceMeta = await getOrCreateDeviceMeta();
  const { publicKeyJwk, privateKey } = await generatePairingEphemeralKeyPair();
  const initiatorPub = JSON.parse(row.initiator_public_key) as JsonWebKey;
  const { fingerprintCode } = await derivePairingSharedAesKey(
    privateKey,
    initiatorPub,
    `${sid}:${nonce}`,
  );

  const { error: updErr } = await client
    .from('pairing_sessions')
    .update({
      responder_device_id: deviceMeta.deviceId,
      responder_public_key: JSON.stringify(publicKeyJwk),
      confirmed_by_responder: true,
    })
    .eq('id', sid)
    .eq('user_id', authSession.user.id);

  if (updErr) throw updErr;

  return {
    session: {
      id: sid,
      challengeNonce: nonce,
      qrPayload: rawQrOrCode,
      expiresAt: row.expires_at,
      fingerprintCode,
      confirmedByInitiator: Boolean(row.confirmed_by_initiator),
      confirmedByResponder: true,
      consumed: Boolean(row.consumed),
    },
    fingerprintCode,
  };
}

export async function pollPairingSessionInitiator(
  sessionId: string,
  nonce: string,
  initiatorPrivateKey: CryptoKey,
): Promise<PairingSessionView> {
  const client = getSupabaseClient();
  const authSession = await getCurrentSession();
  if (!client || !authSession) throw new Error('Not signed in.');

  const { data: row, error } = await client
    .from('pairing_sessions')
    .select('*')
    .eq('id', sessionId)
    .eq('user_id', authSession.user.id)
    .single();

  if (error || !row) throw new Error('Pairing session missing.');

  let fingerprintCode: string | null = null;
  if (row.responder_public_key) {
    const responderPub = JSON.parse(row.responder_public_key) as JsonWebKey;
    const derived = await derivePairingSharedAesKey(
      initiatorPrivateKey,
      responderPub,
      `${sessionId}:${nonce}`,
    );
    fingerprintCode = derived.fingerprintCode;
  }

  return {
    id: row.id,
    challengeNonce: row.challenge_nonce,
    qrPayload: JSON.stringify({ v: 1, sid: row.id, n: row.challenge_nonce }),
    expiresAt: row.expires_at,
    fingerprintCode,
    confirmedByInitiator: Boolean(row.confirmed_by_initiator),
    confirmedByResponder: Boolean(row.confirmed_by_responder),
    consumed: Boolean(row.consumed),
  };
}

export async function confirmAndConsumePairingSession(sessionId: string): Promise<void> {
  const client = getSupabaseClient();
  const authSession = await getCurrentSession();
  if (!client || !authSession) throw new Error('Not signed in.');

  const { error } = await client
    .from('pairing_sessions')
    .update({
      confirmed_by_initiator: true,
      consumed: true,
    })
    .eq('id', sessionId)
    .eq('user_id', authSession.user.id);

  if (error) throw error;
}

/**
 * Deterministic visual 21x21 verification matrix rendered cleanly as SVG for pairing display
 * alongside the short pairing code (dependency-free).
 */
export function buildPairingMatrixCells(payload: string): boolean[][] {
  const size = 21;
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const drawFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const isEdge = r === 0 || r === 6 || c === 0 || c === 6;
        const isInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[r0 + r][c0 + c] = isEdge || isInner;
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inFinder =
        (r < 8 && c < 8) || (r < 8 && c >= size - 8) || (r >= size - 8 && c < 8);
      if (inFinder) continue;
      hash ^= (r * 31 + c * 17 + payload.charCodeAt((r + c) % Math.max(1, payload.length))) | 0;
      hash = Math.imul(hash, 16777619);
      grid[r][c] = (hash & 1) === 1;
    }
  }
  return grid;
}
