import type { JSONContent } from '@tiptap/core';
import regularFontB64 from '../../public/assets/fonts/JetBrainsMono-Regular.ttf?b64';
import boldFontB64 from '../../public/assets/fonts/JetBrainsMono-Bold.ttf?b64';
import { resolveKanglishFallback } from '../editor/transliteration/kanglishToKannada';
import type { DocumentPageSetup } from '../storage/db';
import type { VaultHeader } from './crypto.worker';

export type DocumentExportFormat = 'docx' | 'pdf' | 'md' | 'txt' | 'rtf' | 'html';

let fontWorker: Worker | null = null;
let cryptoWorker: Worker | null = null;
let exportWorker: Worker | null = null;
let spellWorker: Worker | null = null;

let registeredSlotFaces: FontFace[] = [];

function nextId(): string {
  return crypto.randomUUID();
}

function getFontWorker(): Worker {
  if (!fontWorker) {
    fontWorker = new Worker(new URL('./font-shuffler.worker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return fontWorker;
}

export function getCryptoWorker(): Worker {
  if (!cryptoWorker) {
    cryptoWorker = new Worker(new URL('./crypto.worker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return cryptoWorker;
}

function getExportWorker(): Worker {
  if (!exportWorker) {
    exportWorker = new Worker(new URL('./export.worker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return exportWorker;
}

function getSpellWorker(): Worker {
  if (!spellWorker) {
    spellWorker = new Worker(new URL('./spell-kanglish.worker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return spellWorker;
}

function decodeBase64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

let cachedBaseRegular: ArrayBuffer | null = null;
let cachedBaseBold: ArrayBuffer | null = null;

function loadBundledBaseFonts(): { regular: ArrayBuffer; bold: ArrayBuffer } {
  if (!cachedBaseRegular || !cachedBaseBold) {
    cachedBaseRegular = decodeBase64ToArrayBuffer(regularFontB64);
    cachedBaseBold = decodeBase64ToArrayBuffer(boldFontB64);
  }
  // Clone buffers because postMessage transfers ownership
  return {
    regular: cachedBaseRegular.slice(0),
    bold: cachedBaseBold.slice(0),
  };
}

/**
 * Generates and registers 4 independent CSPRNG-shuffled FontFace families
 * ('PrivacySlot0' .. 'PrivacySlot3') for both 400 and 700 weights,
 * with zero network/fetch() calls under connect-src 'none'.
 */
export async function initializeShuffledPrivacyFonts(): Promise<number> {
  const start = performance.now();
  const { regular, bold } = loadBundledBaseFonts();
  const worker = getFontWorker();
  const requestId = nextId();

  const result = await new Promise<{ regularSlots: ArrayBuffer[]; boldSlots: ArrayBuffer[] }>(
    (resolve, reject) => {
      const handler = (ev: MessageEvent) => {
        const d = ev.data;
        if (!d || d.requestId !== requestId) return;
        worker.removeEventListener('message', handler);
        if (d.type === 'FONTS_SHUFFLED') {
          resolve({ regularSlots: d.regularSlots, boldSlots: d.boldSlots });
        } else {
          reject(new Error(d.error || 'Font shuffling failed'));
        }
      };
      worker.addEventListener('message', handler);
      worker.postMessage(
        {
          type: 'SHUFFLE_FONTS',
          requestId,
          regularBuffer: regular,
          boldBuffer: bold,
          slots: 4,
        },
        [regular, bold],
      );
    },
  );

  for (const face of registeredSlotFaces) {
    document.fonts.delete(face);
  }
  registeredSlotFaces = [];

  const loadPromises: Promise<FontFace>[] = [];
  for (let i = 0; i < 4; i++) {
    const family = `PrivacySlot${i}`;
    const regFace = new FontFace(family, result.regularSlots[i], {
      weight: '400',
      style: 'normal',
      display: 'swap',
    });
    const bldFace = new FontFace(family, result.boldSlots[i], {
      weight: '700',
      style: 'normal',
      display: 'swap',
    });
    document.fonts.add(regFace);
    document.fonts.add(bldFace);
    registeredSlotFaces.push(regFace, bldFace);
    loadPromises.push(regFace.load(), bldFace.load());
  }

  await Promise.all(loadPromises);
  return Math.round(performance.now() - start);
}

function callCryptoWorker<T>(
  message: Record<string, unknown>,
  expectedType: string,
  transferables: Transferable[] = [],
): Promise<T> {
  const worker = getCryptoWorker();
  const requestId = nextId();
  return new Promise<T>((resolve, reject) => {
    const handler = (ev: MessageEvent) => {
      const d = ev.data;
      if (!d || d.requestId !== requestId) return;
      worker.removeEventListener('message', handler);
      if (d.type === expectedType) {
        resolve(d as T);
      } else if (d.type === 'CRYPTO_ERROR') {
        reject(new Error(d.error || 'Vault error'));
      } else {
        reject(new Error(`Unexpected vault response: ${d.type}`));
      }
    };
    worker.addEventListener('message', handler);
    worker.postMessage({ ...message, requestId }, transferables);
  });
}

function callSpellWorker<T>(message: Record<string, unknown>, expectedType: string): Promise<T> {
  const worker = getSpellWorker();
  const requestId = nextId();
  return new Promise<T>((resolve, reject) => {
    const handler = (ev: MessageEvent) => {
      const d = ev.data;
      if (!d || d.requestId !== requestId) return;
      worker.removeEventListener('message', handler);
      if (d.type === expectedType) {
        resolve(d as T);
      } else {
        reject(new Error(d.error || 'Dictionary worker error'));
      }
    };
    worker.addEventListener('message', handler);
    worker.postMessage({ ...message, requestId });
  });
}

export async function initSpellKanglishWorker(): Promise<void> {
  await callSpellWorker({ type: 'INIT_DICTIONARIES' }, 'DICTIONARIES_READY');
}

export async function workerSetPersonalDict(words: string[]): Promise<void> {
  await callSpellWorker({ type: 'SET_PERSONAL_DICT', words }, 'PERSONAL_DICT_SET');
}

export async function workerSpellCheck(word: string): Promise<{
  valid: boolean;
  replacement: string | null;
  suggestions: string[];
}> {
  return callSpellWorker({ type: 'CHECK_WORD', word }, 'WORD_CHECKED');
}

export async function workerKannadaCandidates(word: string, limit = 3): Promise<string[]> {
  if (typeof Worker === 'undefined') {
    return resolveKanglishFallback(word).candidates.slice(0, limit);
  }
  const res = await callSpellWorker<{ candidates: string[] }>(
    { type: 'TRANSLITERATE_CANDIDATES', word, limit },
    'TRANSLITERATED_CANDIDATES',
  );
  return res.candidates;
}

export async function workerTransliterateWord(word: string): Promise<{
  shouldConvert: boolean;
  candidates: string[];
  lookupMs: number;
}> {
  if (typeof Worker === 'undefined') {
    return { ...resolveKanglishFallback(word), lookupMs: 0 };
  }
  return callSpellWorker<{
    shouldConvert: boolean;
    candidates: string[];
    lookupMs: number;
  }>({ type: 'TRANSLITERATE_WORD', word }, 'TRANSLITERATION_RESULT');
}

function isConstrainedDevice(): boolean {
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  return typeof mem === 'number' && mem <= 4;
}

export async function workerInitVault(passphrase: string): Promise<{
  header: VaultHeader;
  recoveryKey: string;
}> {
  return callCryptoWorker(
    { type: 'INIT_VAULT', passphrase, isConstrainedDevice: isConstrainedDevice() },
    'VAULT_INITIALIZED',
  );
}

export async function workerUnlockVault(passphrase: string, header: VaultHeader): Promise<void> {
  await callCryptoWorker({ type: 'UNLOCK_VAULT', passphrase, header }, 'VAULT_UNLOCKED');
}

export async function workerRecoverVault(
  recoveryKey: string,
  newPassphrase: string,
  header: VaultHeader,
): Promise<{ header: VaultHeader }> {
  return callCryptoWorker(
    {
      type: 'RECOVER_VAULT',
      recoveryKey,
      newPassphrase,
      header,
      isConstrainedDevice: isConstrainedDevice(),
    },
    'VAULT_RECOVERED',
  );
}

export async function workerLockVault(): Promise<void> {
  await callCryptoWorker({ type: 'LOCK_VAULT' }, 'VAULT_LOCKED');
}

export async function workerHasCryptoKey(): Promise<boolean> {
  const res = await callCryptoWorker<{ unlocked: boolean }>({ type: 'HAS_KEY' }, 'HAS_KEY_RESULT');
  return res.unlocked;
}

export async function workerChangePassphrase(
  currentPassphrase: string,
  newPassphrase: string,
  header: VaultHeader,
): Promise<{ header: VaultHeader; recoveryKey: string }> {
  return callCryptoWorker(
    {
      type: 'CHANGE_PASSPHRASE',
      currentPassphrase,
      newPassphrase,
      header,
      isConstrainedDevice: isConstrainedDevice(),
    },
    'PASSPHRASE_CHANGED',
  );
}

export async function workerInitNamedVault(
  vaultId: string,
  passphrase: string,
): Promise<{ header: VaultHeader; recoveryKey: string }> {
  return callCryptoWorker(
    {
      type: 'INIT_NAMED_VAULT',
      vaultId,
      passphrase,
      isConstrainedDevice: isConstrainedDevice(),
    },
    'NAMED_VAULT_INITIALIZED',
  );
}

export async function workerUnlockNamedVault(
  vaultId: string,
  passphrase: string,
  header: VaultHeader,
): Promise<void> {
  await callCryptoWorker(
    { type: 'UNLOCK_NAMED_VAULT', vaultId, passphrase, header },
    'NAMED_VAULT_UNLOCKED',
  );
}

export async function workerLockNamedVault(vaultId: string): Promise<void> {
  await callCryptoWorker({ type: 'LOCK_NAMED_VAULT', vaultId }, 'NAMED_VAULT_LOCKED');
}

export async function workerLockAllNamedVaults(): Promise<void> {
  await callCryptoWorker({ type: 'LOCK_ALL_NAMED_VAULTS' }, 'ALL_NAMED_VAULTS_LOCKED');
}

export async function workerHasNamedVaultKey(vaultId: string): Promise<boolean> {
  const res = await callCryptoWorker<{ unlocked: boolean }>(
    { type: 'HAS_NAMED_VAULT_KEY', vaultId },
    'HAS_NAMED_VAULT_KEY_RESULT',
  );
  return res.unlocked;
}

export async function workerEncryptDoc(
  docId: string,
  schemaVersion: number,
  jsonContent: JSONContent,
  vaultId?: string | null,
): Promise<{ iv: string; ciphertext: string }> {
  const bytes = new TextEncoder().encode(JSON.stringify(jsonContent));
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return callCryptoWorker(
    { type: 'ENCRYPT_DOC', docId, schemaVersion, plaintext: buf, vaultId },
    'DOC_ENCRYPTED',
    [buf],
  );
}

export async function workerDecryptDoc(
  docId: string,
  schemaVersion: number,
  iv: string,
  ciphertext: string,
  vaultId?: string | null,
): Promise<JSONContent> {
  const res = await callCryptoWorker<{ plaintext: ArrayBuffer }>(
    { type: 'DECRYPT_DOC', docId, schemaVersion, iv, ciphertext, vaultId },
    'DOC_DECRYPTED',
  );
  const text = new TextDecoder().decode(res.plaintext);
  return JSON.parse(text) as JSONContent;
}

export async function workerEncryptEnvelope<T>(
  aad: string,
  payload: T,
  vaultId?: string | null,
): Promise<{ iv: string; ciphertext: string }> {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return callCryptoWorker(
    { type: 'ENCRYPT_ENVELOPE', aad, plaintext: buf, vaultId },
    'ENVELOPE_ENCRYPTED',
    [buf],
  );
}

export async function workerDecryptEnvelope<T>(
  aad: string,
  iv: string,
  ciphertext: string,
  vaultId?: string | null,
): Promise<T> {
  const res = await callCryptoWorker<{ plaintext: ArrayBuffer }>(
    { type: 'DECRYPT_ENVELOPE', aad, iv, ciphertext, vaultId },
    'ENVELOPE_DECRYPTED',
  );
  const text = new TextDecoder().decode(res.plaintext);
  return JSON.parse(text) as T;
}

export async function workerEncryptBytes(
  aad: string,
  buffer: ArrayBuffer,
  vaultId?: string | null,
): Promise<{ iv: string; ciphertext: string }> {
  const clone = buffer.slice(0);
  return callCryptoWorker(
    { type: 'ENCRYPT_BYTES', aad, bytes: clone, vaultId },
    'BYTES_ENCRYPTED',
    [clone],
  );
}

export async function workerDecryptBytes(
  aad: string,
  iv: string,
  ciphertext: string,
  vaultId?: string | null,
): Promise<ArrayBuffer> {
  const res = await callCryptoWorker<{ bytes: ArrayBuffer }>(
    { type: 'DECRYPT_BYTES', aad, iv, ciphertext, vaultId },
    'BYTES_DECRYPTED',
  );
  return res.bytes;
}

export async function workerEncryptBackup(payloadJson: string, passphrase?: string): Promise<string> {
  const bytes = new TextEncoder().encode(payloadJson);
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const res = await callCryptoWorker<{ archive: string }>(
    { type: 'ENCRYPT_BACKUP', payload: buf, passphrase },
    'BACKUP_ENCRYPTED',
    [buf],
  );
  return res.archive;
}

export async function workerDecryptBackup(archiveJson: string, passphrase?: string): Promise<string> {
  const res = await callCryptoWorker<{ payload: ArrayBuffer }>(
    { type: 'DECRYPT_BACKUP', archiveJson, passphrase },
    'BACKUP_DECRYPTED',
  );
  return new TextDecoder().decode(res.payload);
}

export async function workerExportDocument(
  format: DocumentExportFormat,
  title: string,
  doc: JSONContent,
  pageSetup?: DocumentPageSetup,
): Promise<Blob> {
  const worker = getExportWorker();
  const requestId = nextId();
  const typeMap: Record<DocumentExportFormat, string> = {
    docx: 'EXPORT_DOCX',
    pdf: 'EXPORT_PDF',
    md: 'EXPORT_MD',
    txt: 'EXPORT_TXT',
    rtf: 'EXPORT_RTF',
    html: 'EXPORT_HTML',
  };
  return new Promise<Blob>((resolve, reject) => {
    const handler = (ev: MessageEvent) => {
      const d = ev.data;
      if (!d || d.requestId !== requestId) return;
      worker.removeEventListener('message', handler);
      if (d.type === 'EXPORT_READY') {
        resolve(new Blob([d.buffer], { type: d.mime }));
      } else {
        reject(new Error(d.error || 'Download failed'));
      }
    };
    worker.addEventListener('message', handler);
    worker.postMessage({
      type: typeMap[format],
      requestId,
      title,
      doc,
      pageSetup,
    });
  });
}
