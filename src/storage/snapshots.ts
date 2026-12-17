import type { JSONContent } from '@tiptap/core';
import { db, type DocumentSnapshotRecord, type VeilDocDatabase } from './db';
import { workerDecryptEnvelope, workerEncryptEnvelope } from '../workers/workerClient';

export interface DecryptedSnapshot {
  id: string;
  docId: string;
  createdAt: number;
  title: string;
  wordCount: number;
  isManual: boolean;
  content: JSONContent;
}

const MAX_SNAPSHOTS_PER_DOC = 30;

export async function createDocumentSnapshot(
  params: {
    docId: string;
    title: string;
    wordCount: number;
    content: JSONContent;
    encrypted: boolean;
    isManual: boolean;
    vaultId?: string | null;
  },
  database: VeilDocDatabase = db,
): Promise<DocumentSnapshotRecord> {
  const id = crypto.randomUUID();
  const createdAt = Date.now();

  let record: DocumentSnapshotRecord;
  if (params.encrypted) {
    const { iv, ciphertext } = await workerEncryptEnvelope(
      `snapshot:${params.docId}:${id}`,
      {
        title: params.title,
        content: params.content,
      },
      params.vaultId ?? null,
    );
    record = {
      id,
      docId: params.docId,
      createdAt,
      title: params.title,
      wordCount: params.wordCount,
      isManual: params.isManual,
      encrypted: true,
      vaultId: params.vaultId ?? null,
      iv,
      ciphertext,
    };
  } else {
    record = {
      id,
      docId: params.docId,
      createdAt,
      title: params.title,
      wordCount: params.wordCount,
      isManual: params.isManual,
      encrypted: false,
      vaultId: params.vaultId ?? null,
      plainContent: params.content,
    };
  }

  await database.transaction('rw', database.snapshots, async () => {
    await database.snapshots.put(record);
    const existing = await database.snapshots.where('docId').equals(params.docId).toArray();
    if (existing.length > MAX_SNAPSHOTS_PER_DOC) {
      const sorted = existing.sort((a, b) => b.createdAt - a.createdAt);
      const excess = sorted.slice(MAX_SNAPSHOTS_PER_DOC);
      for (const old of excess) {
        await database.snapshots.delete(old.id);
      }
    }
  });

  return record;
}

export async function listDocumentSnapshots(
  docId: string,
  unlocked: boolean,
  database: VeilDocDatabase = db,
  unlockedVaultIds: string[] = [],
): Promise<DecryptedSnapshot[]> {
  const rows = await database.snapshots.where('docId').equals(docId).toArray();
  const sorted = rows.sort((a, b) => b.createdAt - a.createdAt);
  const out: DecryptedSnapshot[] = [];

  for (const row of sorted) {
    if (row.encrypted && row.iv && row.ciphertext) {
      const canDecrypt = row.vaultId
        ? unlockedVaultIds.includes(row.vaultId)
        : unlocked;
      if (!canDecrypt) continue;
      try {
        const dec = await workerDecryptEnvelope<{ title: string; content: JSONContent }>(
          `snapshot:${row.docId}:${row.id}`,
          row.iv,
          row.ciphertext,
          row.vaultId ?? null,
        );
        out.push({
          id: row.id,
          docId: row.docId,
          createdAt: row.createdAt,
          title: dec.title || row.title,
          wordCount: row.wordCount,
          isManual: row.isManual,
          content: dec.content,
        });
      } catch {
        // Ignore snapshot encrypted under prior key
      }
    } else if (row.plainContent) {
      out.push({
        id: row.id,
        docId: row.docId,
        createdAt: row.createdAt,
        title: row.title,
        wordCount: row.wordCount,
        isManual: row.isManual,
        content: row.plainContent,
      });
    }
  }

  return out;
}

export async function deleteSnapshot(
  snapshotId: string,
  database: VeilDocDatabase = db,
): Promise<void> {
  await database.snapshots.delete(snapshotId);
}
