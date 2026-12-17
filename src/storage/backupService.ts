import type { JSONContent } from '@tiptap/core';
import { fromBase64, toBase64 } from '../crypto/e2eeCore';
import {
  db,
  type CustomTemplateRecord,
  type DocumentSnapshotRecord,
  type FolderRecord,
  type JournalEntryRecord,
  type PreferencesRecord,
  type StoredDocumentRecord,
  type TagRecord,
  type TimeCapsuleRecord,
  type VeilDocDatabase,
  type WritingActivityRecord,
} from './db';
import { loadPersonalDictionary, savePersonalDictionary } from './personalDictionary';
import {
  workerDecryptBackup,
  workerDecryptDoc,
  workerDecryptEnvelope,
  workerEncryptBackup,
  workerEncryptDoc,
  workerEncryptEnvelope,
} from '../workers/workerClient';

export interface SerializedAttachment {
  id: string;
  docId: string | null;
  journalId?: string | null;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'image' | 'pdf' | 'audio' | 'file';
  durationSec?: number;
  createdAt: number;
  updatedAt: number;
  dataBase64: string;
}

export interface FullLibraryBackupPayload {
  schemaVersion: 2;
  exportedAt: number;
  app: 'silo-book';
  folders: FolderRecord[];
  tags: TagRecord[];
  documents: Array<
    Omit<StoredDocumentRecord, 'iv' | 'ciphertext' | 'prevIv' | 'prevCiphertext' | 'plainContent' | 'prevPlainContent'> & {
      content: JSONContent;
    }
  >;
  snapshots: Array<{
    id: string;
    docId: string;
    createdAt: number;
    title: string;
    wordCount: number;
    isManual: boolean;
    content: JSONContent;
  }>;
  journalEntries: JournalEntryRecord[];
  timeCapsules: Array<
    Omit<TimeCapsuleRecord, 'iv' | 'ciphertext' | 'plainContent'> & {
      content: JSONContent;
    }
  >;
  attachments: SerializedAttachment[];
  templates: CustomTemplateRecord[];
  writingActivity: WritingActivityRecord[];
  personalWords: string[];
  preferences?: PreferencesRecord;
}

export interface BackupPreviewSummary {
  schemaVersion: number;
  exportedAt: number;
  foldersCount: number;
  documentsCount: number;
  journalCount: number;
  capsulesCount: number;
  tagsCount: number;
  attachmentsCount: number;
  duplicateDocumentIds: number;
}

export type BackupDuplicateStrategy = 'skip' | 'overwrite' | 'merge';

export interface RestoreResultReport {
  foldersRestored: number;
  documentsRestored: number;
  documentsSkipped: number;
  journalsRestored: number;
  capsulesRestored: number;
  tagsRestored: number;
  attachmentsRestored: number;
}

export async function collectFullLibraryBackup(options: {
  vaultEnabled: boolean;
  unlocked: boolean;
  unlockedVaultIds: string[];
  database?: VeilDocDatabase;
  skipWorkerDecrypt?: boolean;
}): Promise<FullLibraryBackupPayload> {
  const database = options.database ?? db;
  const [
    rawFolders,
    rawTags,
    rawDocs,
    rawSnaps,
    rawJournals,
    rawCapsules,
    rawAttachments,
    templates,
    writingActivity,
    preferences,
  ] = await Promise.all([
    database.folders.filter((f) => !f.deletedAt).toArray(),
    database.tags.filter((t) => !t.deletedAt).toArray(),
    database.documents.filter((d) => !d.deletedAt).toArray(),
    database.snapshots.toArray(),
    database.journalEntries.filter((j) => !j.deletedAt).toArray(),
    database.timeCapsules.filter((c) => !c.deletedAt).toArray(),
    database.attachments.filter((a) => !a.deletedAt).toArray(),
    database.templates.toArray(),
    database.writingActivity.toArray(),
    database.preferences.get('primary'),
  ]);

  const documents: FullLibraryBackupPayload['documents'] = [];
  for (const d of rawDocs) {
    if (d.vaultId && !options.unlockedVaultIds.includes(d.vaultId)) continue;
    let content: JSONContent | undefined = d.plainContent;
    if (d.encrypted && d.iv && d.ciphertext && !options.skipWorkerDecrypt) {
      if (!options.unlocked && !d.vaultId) continue;
      content = await workerDecryptDoc(d.id, d.schemaVersion || 1, d.iv, d.ciphertext, d.vaultId ?? null);
    }
    if (!content) continue;
    const {
      iv: _iv,
      ciphertext: _ct,
      prevIv: _piv,
      prevCiphertext: _pct,
      plainContent: _pc,
      prevPlainContent: _ppc,
      ...rest
    } = d;
    documents.push({ ...rest, vaultId: null, content });
  }

  const exportedDocIds = new Set(documents.map((d) => d.id));
  const snapshots: FullLibraryBackupPayload['snapshots'] = [];
  for (const s of rawSnaps) {
    if (!exportedDocIds.has(s.docId)) continue;
    let content: JSONContent | undefined = s.plainContent;
    if (s.encrypted && s.iv && s.ciphertext && !options.skipWorkerDecrypt) {
      content = await workerDecryptDoc(s.docId, 1, s.iv, s.ciphertext, s.vaultId ?? null);
    }
    if (content) {
      snapshots.push({
        id: s.id,
        docId: s.docId,
        createdAt: s.createdAt,
        title: s.title,
        wordCount: s.wordCount,
        isManual: s.isManual,
        content,
      });
    }
  }

  const timeCapsules: FullLibraryBackupPayload['timeCapsules'] = [];
  for (const c of rawCapsules) {
    let content: JSONContent | undefined = c.plainContent;
    if (c.encrypted && c.iv && c.ciphertext && !options.skipWorkerDecrypt) {
      content = await workerDecryptEnvelope<JSONContent>(`capsule:${c.id}`, c.iv, c.ciphertext);
    }
    if (content) {
      const { iv: _iv, ciphertext: _ct, plainContent: _pc, ...rest } = c;
      timeCapsules.push({ ...rest, content });
    }
  }

  const attachments: SerializedAttachment[] = [];
  for (const a of rawAttachments) {
    if (a.vaultId && !options.unlockedVaultIds.includes(a.vaultId)) continue;
    let buf: ArrayBuffer | undefined = a.plainData;
    if (!buf && a.encrypted && a.iv && a.ciphertext && !options.skipWorkerDecrypt) {
      const { workerDecryptBytes } = await import('../workers/workerClient');
      buf = await workerDecryptBytes(`attachment:${a.id}`, a.iv, a.ciphertext, a.vaultId ?? null);
    }
    if (buf) {
      attachments.push({
        id: a.id,
        docId: a.docId,
        journalId: a.journalId ?? null,
        name: a.name,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        kind: a.kind,
        durationSec: a.durationSec,
        createdAt: a.createdAt,
        updatedAt: a.updatedAt,
        dataBase64: toBase64(new Uint8Array(buf)),
      });
    }
  }

  const personalWords = await loadPersonalDictionary(options.vaultEnabled, options.unlocked);

  return {
    schemaVersion: 2,
    exportedAt: Date.now(),
    app: 'silo-book',
    folders: rawFolders.map((f) => ({ ...f, isVault: false, vaultHeader: null })),
    tags: rawTags,
    documents,
    snapshots,
    journalEntries: rawJournals,
    timeCapsules,
    attachments,
    templates,
    writingActivity,
    personalWords,
    preferences,
  };
}

export function validateBackupPayload(raw: unknown): FullLibraryBackupPayload {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid backup structure.');
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.documents)) {
    throw new Error('Backup file is missing documents array.');
  }
  return {
    schemaVersion: 2,
    exportedAt: typeof obj.exportedAt === 'number' ? obj.exportedAt : Date.now(),
    app: 'silo-book',
    folders: Array.isArray(obj.folders) ? (obj.folders as FolderRecord[]) : [],
    tags: Array.isArray(obj.tags) ? (obj.tags as TagRecord[]) : [],
    documents: obj.documents as FullLibraryBackupPayload['documents'],
    snapshots: Array.isArray(obj.snapshots)
      ? (obj.snapshots as FullLibraryBackupPayload['snapshots'])
      : [],
    journalEntries: Array.isArray(obj.journalEntries)
      ? (obj.journalEntries as JournalEntryRecord[])
      : [],
    timeCapsules: Array.isArray(obj.timeCapsules)
      ? (obj.timeCapsules as FullLibraryBackupPayload['timeCapsules'])
      : [],
    attachments: Array.isArray(obj.attachments)
      ? (obj.attachments as SerializedAttachment[])
      : [],
    templates: Array.isArray(obj.templates)
      ? (obj.templates as CustomTemplateRecord[])
      : [],
    writingActivity: Array.isArray(obj.writingActivity)
      ? (obj.writingActivity as WritingActivityRecord[])
      : [],
    personalWords: Array.isArray(obj.personalWords) ? (obj.personalWords as string[]) : [],
    preferences: obj.preferences as PreferencesRecord | undefined,
  };
}

export async function inspectBackupPreview(
  payload: FullLibraryBackupPayload,
  database: VeilDocDatabase = db,
): Promise<BackupPreviewSummary> {
  const existingIds = new Set((await database.documents.toArray()).map((d) => d.id));
  const duplicateDocumentIds = payload.documents.filter((d) => existingIds.has(d.id)).length;
  return {
    schemaVersion: payload.schemaVersion,
    exportedAt: payload.exportedAt,
    foldersCount: payload.folders.length,
    documentsCount: payload.documents.length,
    journalCount: payload.journalEntries.length,
    capsulesCount: payload.timeCapsules.length,
    tagsCount: payload.tags.length,
    attachmentsCount: payload.attachments.length,
    duplicateDocumentIds,
  };
}

export async function restoreFullLibraryBackup(
  payload: FullLibraryBackupPayload,
  options: {
    strategy: BackupDuplicateStrategy;
    vaultEnabled: boolean;
    unlocked: boolean;
    database?: VeilDocDatabase;
    skipWorkerEncrypt?: boolean;
  },
): Promise<RestoreResultReport> {
  const database = options.database ?? db;
  const report: RestoreResultReport = {
    foldersRestored: 0,
    documentsRestored: 0,
    documentsSkipped: 0,
    journalsRestored: 0,
    capsulesRestored: 0,
    tagsRestored: 0,
    attachmentsRestored: 0,
  };

  for (const f of payload.folders) {
    const existing = await database.folders.get(f.id);
    if (existing && options.strategy === 'skip') continue;
    if (existing && options.strategy === 'merge' && existing.updatedAt >= f.updatedAt) continue;
    await database.folders.put({ ...f, deletedAt: null });
    report.foldersRestored += 1;
  }

  for (const t of payload.tags) {
    const existing = await database.tags.get(t.id);
    if (existing && options.strategy === 'skip') continue;
    await database.tags.put({ ...t, deletedAt: null });
    report.tagsRestored += 1;
  }

  for (const doc of payload.documents) {
    const existing = await database.documents.get(doc.id);
    if (existing && options.strategy === 'skip') {
      report.documentsSkipped += 1;
      continue;
    }
    if (existing && options.strategy === 'merge' && existing.updatedAt > doc.updatedAt) {
      report.documentsSkipped += 1;
      continue;
    }

    const encryptNow = options.vaultEnabled && options.unlocked && !options.skipWorkerEncrypt;
    if (encryptNow) {
      const enc = await workerEncryptDoc(doc.id, 1, doc.content);
      await database.documents.put({
        ...doc,
        encrypted: true,
        schemaVersion: 1,
        iv: enc.iv,
        ciphertext: enc.ciphertext,
        plainContent: undefined,
        deletedAt: null,
      });
    } else {
      await database.documents.put({
        ...doc,
        encrypted: false,
        schemaVersion: 1,
        plainContent: doc.content,
        deletedAt: null,
      });
    }
    report.documentsRestored += 1;
  }

  for (const snap of payload.snapshots) {
    const existing = await database.snapshots.get(snap.id);
    if (existing && options.strategy === 'skip') continue;
    const encryptNow = options.vaultEnabled && options.unlocked && !options.skipWorkerEncrypt;
    if (encryptNow) {
      const enc = await workerEncryptDoc(snap.docId, 1, snap.content);
      await database.snapshots.put({
        id: snap.id,
        docId: snap.docId,
        createdAt: snap.createdAt,
        title: snap.title,
        wordCount: snap.wordCount,
        isManual: snap.isManual,
        encrypted: true,
        iv: enc.iv,
        ciphertext: enc.ciphertext,
      } satisfies DocumentSnapshotRecord);
    } else {
      await database.snapshots.put({
        id: snap.id,
        docId: snap.docId,
        createdAt: snap.createdAt,
        title: snap.title,
        wordCount: snap.wordCount,
        isManual: snap.isManual,
        encrypted: false,
        plainContent: snap.content,
      } satisfies DocumentSnapshotRecord);
    }
  }

  for (const j of payload.journalEntries) {
    const existing = await database.journalEntries.get(j.id);
    if (existing && options.strategy === 'skip') continue;
    if (existing && options.strategy === 'merge' && existing.updatedAt > j.updatedAt) continue;
    await database.journalEntries.put({ ...j, deletedAt: null });
    report.journalsRestored += 1;
  }

  for (const c of payload.timeCapsules) {
    const existing = await database.timeCapsules.get(c.id);
    if (existing && options.strategy === 'skip') continue;
    if (existing && options.strategy === 'merge' && existing.updatedAt > c.updatedAt) continue;
    const encryptNow = options.vaultEnabled && options.unlocked && !options.skipWorkerEncrypt;
    if (encryptNow) {
      const enc = await workerEncryptEnvelope(`capsule:${c.id}`, c.content);
      await database.timeCapsules.put({
        ...c,
        encrypted: true,
        iv: enc.iv,
        ciphertext: enc.ciphertext,
        plainContent: undefined,
        deletedAt: null,
      });
    } else {
      await database.timeCapsules.put({
        ...c,
        encrypted: false,
        plainContent: c.content,
        deletedAt: null,
      });
    }
    report.capsulesRestored += 1;
  }

  for (const a of payload.attachments) {
    const existing = await database.attachments.get(a.id);
    if (existing && options.strategy === 'skip') continue;
    const bytes = fromBase64(a.dataBase64);
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    await database.attachments.put({
      id: a.id,
      docId: a.docId,
      journalId: a.journalId ?? null,
      name: a.name,
      mimeType: a.mimeType,
      sizeBytes: a.sizeBytes,
      kind: a.kind,
      durationSec: a.durationSec,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
      encrypted: false,
      plainData: buffer,
      downloadedLocally: true,
      deletedAt: null,
      localVersion: 1,
      serverVersion: 0,
      syncStatus: 'local-only',
    });
    report.attachmentsRestored += 1;
  }

  for (const tpl of payload.templates) {
    await database.templates.put(tpl);
  }
  for (const act of payload.writingActivity) {
    const existing = await database.writingActivity.get(act.date);
    if (!existing) {
      await database.writingActivity.put(act);
    }
  }

  if (payload.personalWords.length > 0 && !options.skipWorkerEncrypt) {
    const existing = await loadPersonalDictionary(options.vaultEnabled, options.unlocked);
    const merged = Array.from(new Set([...existing, ...payload.personalWords]));
    await savePersonalDictionary(merged, options.vaultEnabled, options.unlocked);
  }

  return report;
}

export async function exportEncryptedPrivdocBackup(
  payload: FullLibraryBackupPayload,
  passphrase?: string,
): Promise<string> {
  return workerEncryptBackup(JSON.stringify(payload), passphrase);
}

export async function parseAnyBackupText(
  rawText: string,
  passphrase?: string,
): Promise<FullLibraryBackupPayload> {
  const trimmed = rawText.trim();
  const parsedRaw = JSON.parse(trimmed) as {
    encryptedArchive?: boolean;
    payload?: unknown;
    documents?: unknown;
  };
  if (parsedRaw.encryptedArchive) {
    const plain = await workerDecryptBackup(trimmed, passphrase);
    return validateBackupPayload(JSON.parse(plain));
  }
  return validateBackupPayload(parsedRaw);
}
