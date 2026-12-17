import type { JSONContent } from '@tiptap/core';
import { autocorrectEngine } from '../editor/autocorrect/engine';
import { workerDecryptDoc, workerEncryptDoc } from '../workers/workerClient';
import { db } from './db';

const PERSONAL_DICT_DOC_ID = 'personal-dictionary';

export async function loadPersonalDictionary(
  vaultEnabled: boolean,
  unlocked: boolean,
): Promise<string[]> {
  const rec = await db.personalDictionary.get('primary');
  if (!rec) {
    autocorrectEngine.setPersonalDictionary([]);
    return [];
  }

  if (rec.encrypted && rec.iv && rec.ciphertext) {
    if (!vaultEnabled || !unlocked) {
      autocorrectEngine.setPersonalDictionary([]);
      return [];
    }
    try {
      const json = (await workerDecryptDoc(
        PERSONAL_DICT_DOC_ID,
        1,
        rec.iv,
        rec.ciphertext,
      )) as JSONContent & { words?: string[] };
      const words = Array.isArray(json.words) ? json.words : [];
      autocorrectEngine.setPersonalDictionary(words);
      return words;
    } catch {
      autocorrectEngine.setPersonalDictionary([]);
      return [];
    }
  }

  const words = Array.isArray(rec.words) ? rec.words : [];
  autocorrectEngine.setPersonalDictionary(words);
  return words;
}

export async function savePersonalDictionary(
  words: string[],
  vaultEnabled: boolean,
  unlocked: boolean,
): Promise<void> {
  const normalized = Array.from(new Set(words.map((w) => w.trim().toLowerCase()).filter(Boolean))).sort();
  autocorrectEngine.setPersonalDictionary(normalized);

  if (vaultEnabled && unlocked) {
    const payload: JSONContent & { words: string[] } = {
      type: 'doc',
      words: normalized,
    };
    const { iv, ciphertext } = await workerEncryptDoc(PERSONAL_DICT_DOC_ID, 1, payload);
    await db.personalDictionary.put({
      id: 'primary',
      encrypted: true,
      iv,
      ciphertext,
      words: undefined,
      updatedAt: Date.now(),
    });
  } else if (!vaultEnabled) {
    await db.personalDictionary.put({
      id: 'primary',
      encrypted: false,
      words: normalized,
      updatedAt: Date.now(),
    });
  }
}

export async function addWordToPersonalDictionary(
  word: string,
  vaultEnabled: boolean,
  unlocked: boolean,
): Promise<string[]> {
  const current = await loadPersonalDictionary(vaultEnabled, unlocked);
  const clean = word.trim().toLowerCase();
  if (!clean) return current;
  if (!current.includes(clean)) {
    const next = [...current, clean];
    await savePersonalDictionary(next, vaultEnabled, unlocked);
    return next;
  }
  return current;
}

export async function removeWordFromPersonalDictionary(
  word: string,
  vaultEnabled: boolean,
  unlocked: boolean,
): Promise<string[]> {
  const current = await loadPersonalDictionary(vaultEnabled, unlocked);
  const clean = word.trim().toLowerCase();
  const next = current.filter((w) => w !== clean);
  await savePersonalDictionary(next, vaultEnabled, unlocked);
  return next;
}

export async function migratePersonalDictionaryToVault(): Promise<void> {
  const rec = await db.personalDictionary.get('primary');
  if (!rec || rec.encrypted) return;
  const words = Array.isArray(rec.words) ? rec.words : [];
  await savePersonalDictionary(words, true, true);
}
