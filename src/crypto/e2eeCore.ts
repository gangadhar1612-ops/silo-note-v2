import { argon2id } from 'hash-wasm';
import type { JSONContent } from '@tiptap/core';

export interface VaultHeader {
  version: number;
  kdf: 'argon2id' | 'pbkdf2';
  salt: string; // base64
  memorySize: number; // KiB for argon2id
  iterations: number;
  parallelism: number;
  wrappedDekByPassphrase: string; // base64
  passphraseIv: string; // base64
  wrappedDekByRecovery: string; // base64
  recoveryIv: string; // base64
  keyCheckCiphertext: string; // base64
  keyCheckIv: string; // base64
}

export interface EncryptedEnvelopePayload {
  title: string;
  content: JSONContent;
  folderId: string | null;
  wordCount: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const BASE32_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const KEY_CHECK_MARKER = 'VEILDOC_VAULT_VERIFIED_V1';

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function generateRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

export function formatRecoveryKey(rawBytes: Uint8Array): string {
  const chars: string[] = [];
  let buffer = 0;
  let bitsLeft = 0;
  for (const byte of rawBytes) {
    buffer = (buffer << 8) | byte;
    bitsLeft += 8;
    while (bitsLeft >= 5) {
      bitsLeft -= 5;
      chars.push(BASE32_ALPHABET[(buffer >> bitsLeft) & 0x1f]);
    }
  }
  if (bitsLeft > 0) {
    chars.push(BASE32_ALPHABET[(buffer << (5 - bitsLeft)) & 0x1f]);
  }
  const groups: string[] = [];
  for (let i = 0; i < chars.length; i += 4) {
    groups.push(chars.slice(i, i + 4).join(''));
  }
  return groups.join('-');
}

export function normalizeRecoveryKey(input: string): string {
  return input.toUpperCase().replace(/[^A-Z2-9]/g, '');
}

export async function derivePassphraseKek(
  passphrase: string,
  salt: Uint8Array,
  params: { kdf: 'argon2id' | 'pbkdf2'; memorySize: number; iterations: number; parallelism: number },
): Promise<{ key: CryptoKey; actualKdf: 'argon2id' | 'pbkdf2'; actualIterations: number }> {
  if (params.kdf === 'argon2id') {
    try {
      const derived = await argon2id({
        password: passphrase,
        salt,
        memorySize: params.memorySize,
        iterations: params.iterations,
        parallelism: params.parallelism,
        hashLength: 32,
        outputType: 'binary',
      });
      const copy = new Uint8Array(derived);
      derived.fill(0);
      const key = await crypto.subtle.importKey(
        'raw',
        copy,
        { name: 'AES-GCM' },
        false,
        ['encrypt', 'decrypt'],
      );
      copy.fill(0);
      return { key, actualKdf: 'argon2id', actualIterations: params.iterations };
    } catch {
      // Fallback to OWASP PBKDF2-HMAC-SHA256 >= 600,000 iterations if WASM is restricted
    }
  }

  const pbkdf2Iterations = Math.max(600000, params.kdf === 'pbkdf2' ? params.iterations : 600000);
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  const key = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: pbkdf2Iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  return { key, actualKdf: 'pbkdf2', actualIterations: pbkdf2Iterations };
}

export async function deriveRecoveryKek(
  recoveryKeyFormatted: string,
  salt: Uint8Array,
): Promise<CryptoKey> {
  const normalized = normalizeRecoveryKey(recoveryKeyFormatted);
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(normalized),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 200000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function importNonExtractableAesKey(rawBytes: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    rawBytes as BufferSource,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function aesGcmEncrypt(
  key: CryptoKey,
  plaintext: Uint8Array,
  aadString: string,
): Promise<{ iv: Uint8Array; ciphertext: Uint8Array }> {
  const iv = generateRandomBytes(12); // 96-bit IV
  const aad = encoder.encode(aadString);
  const cipherBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
      additionalData: aad as BufferSource,
    },
    key,
    plaintext as BufferSource,
  );
  return { iv, ciphertext: new Uint8Array(cipherBuffer) };
}

export async function aesGcmDecrypt(
  key: CryptoKey,
  iv: Uint8Array,
  ciphertext: Uint8Array,
  aadString: string,
): Promise<Uint8Array> {
  const aad = encoder.encode(aadString);
  const plainBuffer = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
      additionalData: aad as BufferSource,
    },
    key,
    ciphertext as BufferSource,
  );
  return new Uint8Array(plainBuffer);
}

export async function initVaultCore(
  passphrase: string,
  options?: { isConstrainedDevice?: boolean; forcePbkdf2?: boolean },
): Promise<{ header: VaultHeader; recoveryKey: string; masterKey: CryptoKey }> {
  const salt = generateRandomBytes(16);
  const memorySize = options?.isConstrainedDevice ? 19456 : 65536;
  const iterations = options?.forcePbkdf2 ? 600000 : options?.isConstrainedDevice ? 2 : 3;
  const parallelism = 1;

  const { key: passphraseKek, actualKdf, actualIterations } = await derivePassphraseKek(
    passphrase,
    salt,
    {
      kdf: options?.forcePbkdf2 ? 'pbkdf2' : 'argon2id',
      memorySize,
      iterations,
      parallelism,
    },
  );

  const rawDek = generateRandomBytes(32);
  const recoveryEntropy = generateRandomBytes(20);
  const recoveryKey = formatRecoveryKey(recoveryEntropy);
  recoveryEntropy.fill(0);

  const recoveryKek = await deriveRecoveryKek(recoveryKey, salt);

  const wrappedPass = await aesGcmEncrypt(passphraseKek, rawDek, 'veildoc-dek-passphrase-v1');
  const wrappedRec = await aesGcmEncrypt(recoveryKek, rawDek, 'veildoc-dek-recovery-v1');

  const masterKey = await importNonExtractableAesKey(rawDek);
  rawDek.fill(0);

  const keyCheck = await aesGcmEncrypt(
    masterKey,
    encoder.encode(KEY_CHECK_MARKER),
    'veildoc-keycheck-v1',
  );

  const header: VaultHeader = {
    version: 1,
    kdf: actualKdf,
    salt: toBase64(salt),
    memorySize,
    iterations: actualIterations,
    parallelism,
    wrappedDekByPassphrase: toBase64(wrappedPass.ciphertext),
    passphraseIv: toBase64(wrappedPass.iv),
    wrappedDekByRecovery: toBase64(wrappedRec.ciphertext),
    recoveryIv: toBase64(wrappedRec.iv),
    keyCheckCiphertext: toBase64(keyCheck.ciphertext),
    keyCheckIv: toBase64(keyCheck.iv),
  };

  return { header, recoveryKey, masterKey };
}

export async function unlockVaultCore(
  passphrase: string,
  header: VaultHeader,
): Promise<CryptoKey> {
  const salt = fromBase64(header.salt);
  const { key: passphraseKek } = await derivePassphraseKek(passphrase, salt, {
    kdf: header.kdf,
    memorySize: header.memorySize,
    iterations: header.iterations,
    parallelism: header.parallelism,
  });

  let rawDek: Uint8Array;
  try {
    rawDek = await aesGcmDecrypt(
      passphraseKek,
      fromBase64(header.passphraseIv),
      fromBase64(header.wrappedDekByPassphrase),
      'veildoc-dek-passphrase-v1',
    );
  } catch {
    throw new Error('Incorrect vault passphrase');
  }

  const masterKey = await importNonExtractableAesKey(rawDek);
  rawDek.fill(0);

  const checkBytes = await aesGcmDecrypt(
    masterKey,
    fromBase64(header.keyCheckIv),
    fromBase64(header.keyCheckCiphertext),
    'veildoc-keycheck-v1',
  );
  if (decoder.decode(checkBytes) !== KEY_CHECK_MARKER) {
    throw new Error('Vault integrity check failed');
  }

  return masterKey;
}

export async function recoverVaultCore(
  recoveryKey: string,
  newPassphrase: string,
  header: VaultHeader,
  options?: { isConstrainedDevice?: boolean; forcePbkdf2?: boolean },
): Promise<{ header: VaultHeader; masterKey: CryptoKey }> {
  const oldSalt = fromBase64(header.salt);
  const recoveryKek = await deriveRecoveryKek(recoveryKey, oldSalt);

  let rawDek: Uint8Array;
  try {
    rawDek = await aesGcmDecrypt(
      recoveryKek,
      fromBase64(header.recoveryIv),
      fromBase64(header.wrappedDekByRecovery),
      'veildoc-dek-recovery-v1',
    );
  } catch {
    throw new Error('Invalid recovery key');
  }

  const newSalt = generateRandomBytes(16);
  const memorySize = options?.isConstrainedDevice ? 19456 : 65536;
  const iterations = options?.forcePbkdf2 ? 600000 : options?.isConstrainedDevice ? 2 : 3;

  const { key: newPassphraseKek, actualKdf, actualIterations } = await derivePassphraseKek(
    newPassphrase,
    newSalt,
    {
      kdf: options?.forcePbkdf2 ? 'pbkdf2' : 'argon2id',
      memorySize,
      iterations,
      parallelism: 1,
    },
  );

  const newRecoveryKek = await deriveRecoveryKek(recoveryKey, newSalt);
  const wrappedPass = await aesGcmEncrypt(newPassphraseKek, rawDek, 'veildoc-dek-passphrase-v1');
  const wrappedRec = await aesGcmEncrypt(newRecoveryKek, rawDek, 'veildoc-dek-recovery-v1');

  const masterKey = await importNonExtractableAesKey(rawDek);
  rawDek.fill(0);

  const updatedHeader: VaultHeader = {
    ...header,
    kdf: actualKdf,
    salt: toBase64(newSalt),
    memorySize,
    iterations: actualIterations,
    parallelism: 1,
    wrappedDekByPassphrase: toBase64(wrappedPass.ciphertext),
    passphraseIv: toBase64(wrappedPass.iv),
    wrappedDekByRecovery: toBase64(wrappedRec.ciphertext),
    recoveryIv: toBase64(wrappedRec.iv),
  };

  return { header: updatedHeader, masterKey };
}

export async function changePassphraseCore(
  currentPassphrase: string,
  newPassphrase: string,
  header: VaultHeader,
  options?: { isConstrainedDevice?: boolean; forcePbkdf2?: boolean },
): Promise<{ header: VaultHeader; recoveryKey: string; masterKey: CryptoKey }> {
  const oldSalt = fromBase64(header.salt);
  const { key: currentKek } = await derivePassphraseKek(currentPassphrase, oldSalt, {
    kdf: header.kdf,
    memorySize: header.memorySize,
    iterations: header.iterations,
    parallelism: header.parallelism,
  });

  let rawDek: Uint8Array;
  try {
    rawDek = await aesGcmDecrypt(
      currentKek,
      fromBase64(header.passphraseIv),
      fromBase64(header.wrappedDekByPassphrase),
      'veildoc-dek-passphrase-v1',
    );
  } catch {
    throw new Error('Current passphrase is incorrect');
  }

  const newSalt = generateRandomBytes(16);
  const memorySize = options?.isConstrainedDevice ? 19456 : 65536;
  const iterations = options?.forcePbkdf2 ? 600000 : options?.isConstrainedDevice ? 2 : 3;

  const { key: newPassphraseKek, actualKdf, actualIterations } = await derivePassphraseKek(
    newPassphrase,
    newSalt,
    {
      kdf: options?.forcePbkdf2 ? 'pbkdf2' : 'argon2id',
      memorySize,
      iterations,
      parallelism: 1,
    },
  );

  const recoveryEntropy = generateRandomBytes(20);
  const recoveryKey = formatRecoveryKey(recoveryEntropy);
  recoveryEntropy.fill(0);

  const recoveryKek = await deriveRecoveryKek(recoveryKey, newSalt);
  const wrappedPass = await aesGcmEncrypt(newPassphraseKek, rawDek, 'veildoc-dek-passphrase-v1');
  const wrappedRec = await aesGcmEncrypt(recoveryKek, rawDek, 'veildoc-dek-recovery-v1');

  const masterKey = await importNonExtractableAesKey(rawDek);
  rawDek.fill(0);

  const updatedHeader: VaultHeader = {
    ...header,
    version: header.version + 1,
    kdf: actualKdf,
    salt: toBase64(newSalt),
    memorySize,
    iterations: actualIterations,
    parallelism: 1,
    wrappedDekByPassphrase: toBase64(wrappedPass.ciphertext),
    passphraseIv: toBase64(wrappedPass.iv),
    wrappedDekByRecovery: toBase64(wrappedRec.ciphertext),
    recoveryIv: toBase64(wrappedRec.iv),
  };

  return { header: updatedHeader, recoveryKey, masterKey };
}

export async function encryptEnvelopeBytesCore(
  masterKey: CryptoKey,
  aadString: string,
  plainBytes: Uint8Array,
): Promise<{ iv: string; ciphertext: string }> {
  const { iv, ciphertext } = await aesGcmEncrypt(masterKey, plainBytes, aadString);
  return { iv: toBase64(iv), ciphertext: toBase64(ciphertext) };
}

export async function decryptEnvelopeBytesCore(
  masterKey: CryptoKey,
  aadString: string,
  ivB64: string,
  ciphertextB64: string,
): Promise<Uint8Array> {
  return aesGcmDecrypt(masterKey, fromBase64(ivB64), fromBase64(ciphertextB64), aadString);
}

export async function encryptJsonEnvelopeCore(
  masterKey: CryptoKey,
  aadString: string,
  payload: unknown,
): Promise<{ iv: string; ciphertext: string }> {
  const bytes = encoder.encode(JSON.stringify(payload));
  try {
    return await encryptEnvelopeBytesCore(masterKey, aadString, bytes);
  } finally {
    bytes.fill(0);
  }
}

export async function decryptJsonEnvelopeCore<T>(
  masterKey: CryptoKey,
  aadString: string,
  ivB64: string,
  ciphertextB64: string,
): Promise<T> {
  const plain = await decryptEnvelopeBytesCore(masterKey, aadString, ivB64, ciphertextB64);
  return JSON.parse(decoder.decode(plain)) as T;
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes = typeof input === 'string' ? encoder.encode(input) : input;
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function generatePairingEphemeralKeyPair(): Promise<{
  publicKeyJwk: JsonWebKey;
  privateKey: CryptoKey;
}> {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits'],
  );
  const publicKeyJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  return { publicKeyJwk, privateKey: pair.privateKey };
}

export async function derivePairingSharedAesKey(
  privateKey: CryptoKey,
  peerPublicKeyJwk: JsonWebKey,
  sessionSalt: string,
): Promise<{ aesKey: CryptoKey; fingerprintCode: string }> {
  const peerPublicKey = await crypto.subtle.importKey(
    'jwk',
    peerPublicKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: peerPublicKey },
    privateKey,
    256,
  );
  const hkdfKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, [
    'deriveBits',
    'deriveKey',
  ]);
  const saltBytes = encoder.encode(`silo-book-pairing:${sessionSalt}`);
  const aesKey = await crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: saltBytes,
      info: encoder.encode('silo-book-pairing-aes256gcm-v1'),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  const verifyBits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: saltBytes,
      info: encoder.encode('silo-book-pairing-sas-v1'),
    },
    hkdfKey,
    32,
  );
  const num = new DataView(verifyBits).getUint32(0, false) % 1_000_000;
  const fingerprintCode = String(num).padStart(6, '0');
  return { aesKey, fingerprintCode };
}

