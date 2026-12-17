import Dexie, { type Table } from 'dexie';
import type { JSONContent } from '@tiptap/core';
import type { VaultHeader } from '../crypto/e2eeCore';

export type DocSyncStatus =
  | 'local-only'
  | 'pending'
  | 'syncing'
  | 'synced'
  | 'failed'
  | 'conflict';

export type PageBackground = 'white' | 'warm' | 'dark';
export type PageMargins = 'narrow' | 'normal' | 'wide';
export type DocumentKind = 'note' | 'journal' | 'capsule' | 'letter' | 'milestone';
export type TimeCapsuleState = 'draft' | 'sealed' | 'waiting' | 'ready' | 'opened';
export type ThemeMode = 'light' | 'dark' | 'system' | 'reading' | 'focus';

export interface DocumentPageSetup {
  background: PageBackground;
  margins: PageMargins;
  widthPx?: number;
}

export const DEFAULT_PAGE_SETUP: DocumentPageSetup = {
  background: 'white',
  margins: 'normal',
  widthPx: 760,
};

export interface StoredDocumentRecord {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  wordCount: number;
  encrypted: boolean;
  schemaVersion: number;
  iv?: string;
  ciphertext?: string;
  prevIv?: string;
  prevCiphertext?: string;
  plainContent?: JSONContent;
  prevPlainContent?: JSONContent;
  starred?: boolean;
  pageSetup?: DocumentPageSetup;
  folderId?: string | null;
  deletedAt?: number | null;
  archivedAt?: number | null;
  docType?: DocumentKind;
  tags?: string[];
  internalLinks?: string[];
  vaultId?: string | null;
  journalDate?: string | null;
  mood?: string | null;
  isMilestone?: boolean;
  localVersion?: number;
  serverVersion?: number;
  syncStatus?: DocSyncStatus;
  ownerUserId?: string | null;
  conflictParentId?: string | null;
  encryptionMetadata?: {
    algorithm: 'AES-256-GCM';
    keyVersion: number;
    vaultId?: string | null;
  };
}

export interface DocumentSnapshotRecord {
  id: string;
  docId: string;
  createdAt: number;
  title: string;
  wordCount: number;
  isManual: boolean;
  encrypted: boolean;
  vaultId?: string | null;
  iv?: string;
  ciphertext?: string;
  plainContent?: JSONContent;
}

export interface FolderRecord {
  id: string;
  name: string;
  parentId?: string | null;
  color?: string;
  coverPattern?: string;
  pinned?: boolean;
  isVault?: boolean;
  vaultHeader?: VaultHeader | null;
  autoLockMinutes?: number;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
  localVersion: number;
  serverVersion: number;
  syncStatus: DocSyncStatus;
  ownerUserId?: string | null;
}

export interface TagRecord {
  id: string;
  name: string;
  color: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
  localVersion: number;
  serverVersion: number;
  syncStatus: DocSyncStatus;
  ownerUserId?: string | null;
}

export interface JournalEntryRecord {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  mood: string;
  highlights: string;
  gratitude: string;
  reflection: string;
  docId?: string | null;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  encrypted: boolean;
  iv?: string;
  ciphertext?: string;
  deletedAt?: number | null;
  localVersion: number;
  serverVersion: number;
  syncStatus: DocSyncStatus;
  ownerUserId?: string | null;
}

export interface TimeCapsuleRecord {
  id: string;
  title: string;
  category: string;
  state: TimeCapsuleState;
  openAt: number;
  sealedAt?: number | null;
  openedAt?: number | null;
  createdAt: number;
  updatedAt: number;
  encrypted: boolean;
  iv?: string;
  ciphertext?: string;
  plainContent?: JSONContent;
  sealedDigest?: string; // SHA-256 hex digest of original sealed content to verify preservation
  deletedAt?: number | null;
  localVersion: number;
  serverVersion: number;
  syncStatus: DocSyncStatus;
  ownerUserId?: string | null;
}

export type AttachmentKind = 'image' | 'pdf' | 'audio' | 'file';

export interface AttachmentRecord {
  id: string;
  docId: string | null;
  journalId?: string | null;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: AttachmentKind;
  durationSec?: number;
  createdAt: number;
  updatedAt: number;
  encrypted: boolean;
  vaultId?: string | null;
  iv?: string;
  ciphertext?: string;
  plainData?: ArrayBuffer;
  downloadedLocally: boolean;
  deletedAt?: number | null;
  localVersion: number;
  serverVersion: number;
  syncStatus: DocSyncStatus;
  ownerUserId?: string | null;
}

export interface CustomTemplateRecord {
  id: string;
  label: string;
  title: string;
  category: string;
  content: JSONContent;
  createdAt: number;
  updatedAt: number;
}

export interface WritingActivityRecord {
  date: string; // YYYY-MM-DD
  wordsWritten: number;
  sessionsCount: number;
  focusMinutes: number;
  updatedAt: number;
}

export interface TombstoneRecord {
  id: string; // `${entityType}:${entityId}`
  entityType: 'document' | 'folder' | 'tag' | 'journal' | 'capsule' | 'attachment';
  entityId: string;
  deletedAt: number;
  syncedAt?: number | null;
  ownerUserId?: string | null;
}

export interface PreferencesRecord {
  id: string;
  themeMode: ThemeMode;
  accentColor: string;
  language: string;
  dateFormat: 'YYYY-MM-DD' | 'MMM D, YYYY' | 'DD/MM/YYYY';
  timeFormat: '12h' | '24h';
  defaultNotebookId: string | null;
  editorFont: 'sans' | 'serif' | 'mono';
  editorFontSize: number;
  editorLineHeight: string;
  editorWidth: number;
  markdownShortcuts: boolean;
  defaultTemplateId: string;
  selectiveSyncFolderIds: string[] | null;
  updatedAt: number;
}

export type SyncEntityType = 'document' | 'folder' | 'tag' | 'journal' | 'capsule' | 'attachment';

export interface SyncQueueItem {
  id: string;
  entityType: SyncEntityType;
  entityId: string;
  operation: 'upsert' | 'delete';
  enqueuedAt: number;
  retryCount: number;
  nextRetryAt: number;
  status: 'queued' | 'in-flight' | 'failed';
  lastError?: string | null;
}

export interface ConflictRecord {
  id: string;
  docId: string;
  detectedAt: number;
  resolved: boolean;
  localTitle: string;
  localContent: JSONContent;
  localUpdatedAt: number;
  localVersion: number;
  remoteTitle: string;
  remoteContent: JSONContent;
  remoteUpdatedAt: number;
  remoteVersion: number;
  remoteDeviceId?: string | null;
}

export interface DeviceMetaRecord {
  id: string;
  deviceId: string;
  deviceName: string;
  platform: string;
  appVersion: string;
  autoSyncEnabled: boolean;
  updatedAt: number;
}

export interface SyncStateRecord {
  id: string;
  userId: string | null;
  lastPullAt: string | null;
  lastSyncedAt: number | null;
  guestChoiceDismissed: boolean;
  migratedGuestUserIds: string[];
}

export interface VaultMetaRecord {
  id: string;
  enabled: boolean;
  header: VaultHeader | null;
  updatedAt: number;
}

export interface PersonalDictionaryRecord {
  id: string;
  encrypted: boolean;
  iv?: string;
  ciphertext?: string;
  words?: string[];
  updatedAt: number;
}

export const DEFAULT_PREFERENCES: PreferencesRecord = {
  id: 'primary',
  themeMode: 'system',
  accentColor: '#3730A3',
  language: 'English',
  dateFormat: 'MMM D, YYYY',
  timeFormat: '12h',
  defaultNotebookId: null,
  editorFont: 'sans',
  editorFontSize: 16,
  editorLineHeight: '1.6',
  editorWidth: 760,
  markdownShortcuts: true,
  defaultTemplateId: 'blank',
  selectiveSyncFolderIds: null,
  updatedAt: 0,
};

export class VeilDocDatabase extends Dexie {
  documents!: Table<StoredDocumentRecord, string>;
  snapshots!: Table<DocumentSnapshotRecord, string>;
  vaultMeta!: Table<VaultMetaRecord, string>;
  personalDictionary!: Table<PersonalDictionaryRecord, string>;
  folders!: Table<FolderRecord, string>;
  syncQueue!: Table<SyncQueueItem, string>;
  deviceMeta!: Table<DeviceMetaRecord, string>;
  syncState!: Table<SyncStateRecord, string>;
  conflicts!: Table<ConflictRecord, string>;
  tags!: Table<TagRecord, string>;
  journalEntries!: Table<JournalEntryRecord, string>;
  timeCapsules!: Table<TimeCapsuleRecord, string>;
  attachments!: Table<AttachmentRecord, string>;
  templates!: Table<CustomTemplateRecord, string>;
  writingActivity!: Table<WritingActivityRecord, string>;
  tombstones!: Table<TombstoneRecord, string>;
  preferences!: Table<PreferencesRecord, string>;

  constructor(dbName = 'VeilDocOfflineDB') {
    super(dbName);
    this.version(1).stores({
      documents: 'id, updatedAt, createdAt, title',
      vaultMeta: 'id',
    });
    this.version(2).stores({
      documents: 'id, updatedAt, createdAt, title',
      vaultMeta: 'id',
      personalDictionary: 'id, updatedAt',
    });
    this.version(3)
      .stores({
        documents:
          'id, folderId, updatedAt, createdAt, deletedAt, syncStatus, localVersion, serverVersion, ownerUserId',
        vaultMeta: 'id',
        personalDictionary: 'id, updatedAt',
        folders: 'id, updatedAt, deletedAt, syncStatus, ownerUserId',
        syncQueue: 'id, entityType, entityId, status, nextRetryAt, enqueuedAt',
        deviceMeta: 'id',
        syncState: 'id',
        conflicts: 'id, docId, detectedAt, resolved',
      })
      .upgrade(async (tx) => {
        await tx
          .table('documents')
          .toCollection()
          .modify((doc: StoredDocumentRecord) => {
            if (doc.localVersion === undefined) doc.localVersion = 1;
            if (doc.serverVersion === undefined) doc.serverVersion = 0;
            if (doc.syncStatus === undefined) doc.syncStatus = 'local-only';
            if (doc.deletedAt === undefined) doc.deletedAt = null;
            if (doc.folderId === undefined) doc.folderId = null;
          });
      });

    this.version(4)
      .stores({
        documents:
          'id, folderId, updatedAt, createdAt, deletedAt, starred, syncStatus, localVersion, serverVersion, ownerUserId',
        snapshots: 'id, docId, createdAt',
        vaultMeta: 'id',
        personalDictionary: 'id, updatedAt',
        folders: 'id, updatedAt, deletedAt, syncStatus, ownerUserId',
        syncQueue: 'id, entityType, entityId, status, nextRetryAt, enqueuedAt',
        deviceMeta: 'id',
        syncState: 'id',
        conflicts: 'id, docId, detectedAt, resolved',
      })
      .upgrade(async (tx) => {
        await tx
          .table('documents')
          .toCollection()
          .modify((doc: StoredDocumentRecord) => {
            if (doc.starred === undefined) doc.starred = false;
            if (doc.pageSetup === undefined) doc.pageSetup = { ...DEFAULT_PAGE_SETUP };
          });
      });

    this.version(5)
      .stores({
        documents:
          'id, folderId, vaultId, docType, journalDate, updatedAt, createdAt, deletedAt, archivedAt, starred, syncStatus, localVersion, serverVersion, ownerUserId, *tags, *internalLinks',
        snapshots: 'id, docId, createdAt',
        vaultMeta: 'id',
        personalDictionary: 'id, updatedAt',
        folders: 'id, parentId, isVault, pinned, updatedAt, deletedAt, syncStatus, ownerUserId',
        syncQueue: 'id, entityType, entityId, status, nextRetryAt, enqueuedAt',
        deviceMeta: 'id',
        syncState: 'id',
        conflicts: 'id, docId, detectedAt, resolved',
        tags: 'id, name, updatedAt, deletedAt, syncStatus, ownerUserId',
        journalEntries: 'id, date, docId, updatedAt, deletedAt, syncStatus, ownerUserId',
        timeCapsules: 'id, state, openAt, updatedAt, deletedAt, syncStatus, ownerUserId',
        attachments: 'id, docId, journalId, kind, updatedAt, deletedAt, syncStatus, ownerUserId',
        templates: 'id, category, updatedAt',
        writingActivity: 'date, updatedAt',
        tombstones: 'id, entityType, entityId, deletedAt, ownerUserId',
        preferences: 'id',
      })
      .upgrade(async (tx) => {
        await tx
          .table('documents')
          .toCollection()
          .modify((doc: StoredDocumentRecord) => {
            if (doc.archivedAt === undefined) doc.archivedAt = null;
            if (doc.docType === undefined) doc.docType = 'note';
            if (doc.tags === undefined) doc.tags = [];
            if (doc.internalLinks === undefined) doc.internalLinks = [];
            if (doc.vaultId === undefined) doc.vaultId = null;
          });
        await tx
          .table('folders')
          .toCollection()
          .modify((folder: FolderRecord) => {
            if (folder.parentId === undefined) folder.parentId = null;
            if (folder.pinned === undefined) folder.pinned = false;
            if (folder.isVault === undefined) folder.isVault = false;
          });
      });
  }
}

export const db = new VeilDocDatabase();

export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014
  );
}

export async function getVaultMeta(database: VeilDocDatabase = db): Promise<VaultMetaRecord | undefined> {
  return database.vaultMeta.get('primary');
}

export async function saveVaultMeta(meta: VaultMetaRecord, database: VeilDocDatabase = db): Promise<void> {
  await database.vaultMeta.put(meta);
}

export async function getPreferences(database: VeilDocDatabase = db): Promise<PreferencesRecord> {
  const existing = await database.preferences.get('primary');
  if (existing) return { ...DEFAULT_PREFERENCES, ...existing };
  const initial = { ...DEFAULT_PREFERENCES, updatedAt: Date.now() };
  await database.preferences.put(initial);
  return initial;
}

export async function savePreferences(
  patch: Partial<Omit<PreferencesRecord, 'id'>>,
  database: VeilDocDatabase = db,
): Promise<PreferencesRecord> {
  const cur = await getPreferences(database);
  const next: PreferencesRecord = {
    ...cur,
    ...patch,
    id: 'primary',
    updatedAt: Date.now(),
  };
  await database.preferences.put(next);
  return next;
}

export async function getSyncState(database: VeilDocDatabase = db): Promise<SyncStateRecord> {
  const existing = await database.syncState.get('primary');
  if (existing) return existing;
  const initial: SyncStateRecord = {
    id: 'primary',
    userId: null,
    lastPullAt: null,
    lastSyncedAt: null,
    guestChoiceDismissed: false,
    migratedGuestUserIds: [],
  };
  await database.syncState.put(initial);
  return initial;
}

export async function updateSyncState(
  patch: Partial<Omit<SyncStateRecord, 'id'>>,
  database: VeilDocDatabase = db,
): Promise<SyncStateRecord> {
  const cur = await getSyncState(database);
  const next: SyncStateRecord = { ...cur, ...patch, id: 'primary' };
  await database.syncState.put(next);
  return next;
}

export async function getOrCreateDeviceMeta(
  database: VeilDocDatabase = db,
): Promise<DeviceMetaRecord> {
  const existing = await database.deviceMeta.get('current');
  if (existing) return existing;

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const platform = /iPhone|iPad|iPod/i.test(ua)
    ? 'iOS'
    : /Android/i.test(ua)
      ? 'Android'
      : /Mac/i.test(ua)
        ? 'macOS'
        : /Win/i.test(ua)
          ? 'Windows'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Web';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
      ? 'Chrome'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Safari\//i.test(ua)
          ? 'Safari'
          : 'Browser';

  const record: DeviceMetaRecord = {
    id: 'current',
    deviceId: crypto.randomUUID(),
    deviceName: `${platform} (${browser})`,
    platform: platform.toLowerCase(),
    appVersion: '3.0.0',
    autoSyncEnabled: true,
    updatedAt: Date.now(),
  };
  await database.deviceMeta.put(record);
  return record;
}

export async function enqueueSyncOperation(
  entityType: SyncEntityType,
  entityId: string,
  operation: 'upsert' | 'delete',
  database: VeilDocDatabase = db,
): Promise<void> {
  await database.syncQueue.put({
    id: `${entityType}:${entityId}`,
    entityType,
    entityId,
    operation,
    enqueuedAt: Date.now(),
    retryCount: 0,
    nextRetryAt: Date.now(),
    status: 'queued',
    lastError: null,
  });
}

async function resolveOwnerAndQueueFlag(
  database: VeilDocDatabase,
  explicitQueue?: boolean,
): Promise<{ queue: boolean; ownerUserId: string | null }> {
  const syncState = await database.syncState.get('primary');
  const ownerUserId = syncState?.userId ?? null;
  const queue = explicitQueue !== undefined ? explicitQueue : Boolean(ownerUserId);
  return { queue, ownerUserId };
}

export async function saveDocumentCrashSafe(
  record: StoredDocumentRecord,
  options?: { queueForSync?: boolean; database?: VeilDocDatabase; skipVersionBump?: boolean },
): Promise<void> {
  const database = options?.database ?? db;
  await database.transaction('rw', [database.documents, database.syncQueue, database.syncState], async () => {
    const existing = await database.documents.get(record.id);
    const { queue, ownerUserId } = await resolveOwnerAndQueueFlag(database, options?.queueForSync);
    const nextLocalVersion = options?.skipVersionBump
      ? record.localVersion ?? existing?.localVersion ?? 1
      : (existing?.localVersion ?? 0) + 1;

    const resolvedOwner =
      record.ownerUserId !== undefined ? record.ownerUserId : existing?.ownerUserId ?? ownerUserId;
    const resolvedSyncStatus: DocSyncStatus =
      record.syncStatus !== undefined
        ? record.syncStatus
        : queue
          ? 'pending'
          : existing?.syncStatus ?? 'local-only';

    const nextRecord: StoredDocumentRecord = {
      ...existing,
      ...record,
      starred: record.starred !== undefined ? record.starred : existing?.starred ?? false,
      pageSetup: record.pageSetup !== undefined ? record.pageSetup : existing?.pageSetup ?? DEFAULT_PAGE_SETUP,
      folderId: record.folderId !== undefined ? record.folderId : existing?.folderId ?? null,
      deletedAt: record.deletedAt !== undefined ? record.deletedAt : existing?.deletedAt ?? null,
      archivedAt: record.archivedAt !== undefined ? record.archivedAt : existing?.archivedAt ?? null,
      docType: record.docType !== undefined ? record.docType : existing?.docType ?? 'note',
      tags: record.tags !== undefined ? record.tags : existing?.tags ?? [],
      internalLinks: record.internalLinks !== undefined ? record.internalLinks : existing?.internalLinks ?? [],
      vaultId: record.vaultId !== undefined ? record.vaultId : existing?.vaultId ?? null,
      serverVersion: record.serverVersion ?? existing?.serverVersion ?? 0,
      localVersion: nextLocalVersion,
      ownerUserId: resolvedOwner,
      syncStatus: resolvedSyncStatus,
      prevIv: existing?.iv,
      prevCiphertext: existing?.ciphertext,
      prevPlainContent: existing?.plainContent,
    };

    await database.documents.put(nextRecord);

    if (queue) {
      await enqueueSyncOperation(
        'document',
        record.id,
        nextRecord.deletedAt ? 'delete' : 'upsert',
        database,
      );
    }
  });
}

export async function toggleStarDocument(
  docId: string,
  database: VeilDocDatabase = db,
): Promise<boolean> {
  let nextStarred = false;
  await database.transaction('rw', [database.documents, database.syncQueue, database.syncState], async () => {
    const existing = await database.documents.get(docId);
    if (!existing) return;
    nextStarred = !existing.starred;
    const { queue } = await resolveOwnerAndQueueFlag(database);
    await database.documents.update(docId, {
      starred: nextStarred,
      updatedAt: Date.now(),
      localVersion: (existing.localVersion ?? 0) + 1,
      syncStatus: queue ? 'pending' : existing.syncStatus ?? 'local-only',
    });
    if (queue) {
      await enqueueSyncOperation('document', docId, 'upsert', database);
    }
  });
  return nextStarred;
}

export async function updateDocumentPageSetup(
  docId: string,
  pageSetup: DocumentPageSetup,
  database: VeilDocDatabase = db,
): Promise<void> {
  await database.transaction('rw', [database.documents, database.syncQueue, database.syncState], async () => {
    const existing = await database.documents.get(docId);
    if (!existing) return;
    const { queue } = await resolveOwnerAndQueueFlag(database);
    await database.documents.update(docId, {
      pageSetup,
      updatedAt: Date.now(),
      localVersion: (existing.localVersion ?? 0) + 1,
      syncStatus: queue ? 'pending' : existing.syncStatus ?? 'local-only',
    });
    if (queue) {
      await enqueueSyncOperation('document', docId, 'upsert', database);
    }
  });
}

export async function softDeleteDocumentCrashSafe(
  docId: string,
  options?: { queueForSync?: boolean; database?: VeilDocDatabase },
): Promise<void> {
  const database = options?.database ?? db;
  await database.transaction(
    'rw',
    [database.documents, database.syncQueue, database.syncState, database.tombstones],
    async () => {
      const existing = await database.documents.get(docId);
      if (!existing) return;
      const now = Date.now();
      const { queue, ownerUserId } = await resolveOwnerAndQueueFlag(database, options?.queueForSync);
      await database.documents.put({
        ...existing,
        deletedAt: now,
        updatedAt: now,
        localVersion: (existing.localVersion ?? 0) + 1,
        syncStatus: queue ? 'pending' : existing.syncStatus ?? 'local-only',
      });
      await database.tombstones.put({
        id: `document:${docId}`,
        entityType: 'document',
        entityId: docId,
        deletedAt: now,
        syncedAt: null,
        ownerUserId: existing.ownerUserId ?? ownerUserId,
      });
      if (queue) {
        await enqueueSyncOperation('document', docId, 'delete', database);
      }
    },
  );
}

export async function restoreDocumentCrashSafe(
  docId: string,
  options?: { queueForSync?: boolean; database?: VeilDocDatabase },
): Promise<void> {
  const database = options?.database ?? db;
  await database.transaction(
    'rw',
    [database.documents, database.syncQueue, database.syncState, database.tombstones],
    async () => {
      const existing = await database.documents.get(docId);
      if (!existing) return;
      const now = Date.now();
      const { queue } = await resolveOwnerAndQueueFlag(database, options?.queueForSync);
      await database.documents.put({
        ...existing,
        deletedAt: null,
        updatedAt: now,
        localVersion: (existing.localVersion ?? 0) + 1,
        syncStatus: queue ? 'pending' : existing.syncStatus ?? 'local-only',
      });
      await database.tombstones.delete(`document:${docId}`);
      if (queue) {
        await enqueueSyncOperation('document', docId, 'upsert', database);
      }
    },
  );
}

export async function purgeExpiredTrash(
  retentionDays = 7,
  database: VeilDocDatabase = db,
): Promise<number> {
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const expired = await database.documents
    .filter((d) => typeof d.deletedAt === 'number' && d.deletedAt > 0 && d.deletedAt < cutoff)
    .toArray();
  if (expired.length === 0) return 0;

  await database.transaction('rw', [database.documents, database.snapshots, database.tombstones], async () => {
    for (const doc of expired) {
      await database.documents.delete(doc.id);
      await database.snapshots.where('docId').equals(doc.id).delete();
      await database.tombstones.put({
        id: `document:${doc.id}`,
        entityType: 'document',
        entityId: doc.id,
        deletedAt: doc.deletedAt ?? Date.now(),
        syncedAt: null,
        ownerUserId: doc.ownerUserId ?? null,
      });
    }
  });
  return expired.length;
}

export async function saveFolderCrashSafe(
  folder: FolderRecord,
  options?: { queueForSync?: boolean; database?: VeilDocDatabase; skipVersionBump?: boolean },
): Promise<void> {
  const database = options?.database ?? db;
  await database.transaction('rw', [database.folders, database.syncQueue, database.syncState], async () => {
    const existing = await database.folders.get(folder.id);
    const { queue, ownerUserId } = await resolveOwnerAndQueueFlag(database, options?.queueForSync);
    const nextLocalVersion = options?.skipVersionBump
      ? folder.localVersion ?? existing?.localVersion ?? 1
      : (existing?.localVersion ?? 0) + 1;

    const nextFolder: FolderRecord = {
      ...existing,
      ...folder,
      localVersion: nextLocalVersion,
      serverVersion: folder.serverVersion ?? existing?.serverVersion ?? 0,
      ownerUserId: folder.ownerUserId !== undefined ? folder.ownerUserId : existing?.ownerUserId ?? ownerUserId,
      syncStatus: queue ? 'pending' : folder.syncStatus ?? existing?.syncStatus ?? 'local-only',
    };
    await database.folders.put(nextFolder);
    if (queue) {
      await enqueueSyncOperation(
        'folder',
        folder.id,
        nextFolder.deletedAt ? 'delete' : 'upsert',
        database,
      );
    }
  });
}

export async function softDeleteFolderCrashSafe(
  folderId: string,
  options?: { queueForSync?: boolean; database?: VeilDocDatabase },
): Promise<void> {
  const database = options?.database ?? db;
  await database.transaction(
    'rw',
    [database.folders, database.documents, database.syncQueue, database.syncState, database.tombstones],
    async () => {
      const existing = await database.folders.get(folderId);
      if (!existing) return;
      const now = Date.now();
      const { queue, ownerUserId } = await resolveOwnerAndQueueFlag(database, options?.queueForSync);
      const affectedDocs = await database.documents.where('folderId').equals(folderId).toArray();
      for (const d of affectedDocs) {
        await database.documents.update(d.id, {
          folderId: null,
          updatedAt: now,
          localVersion: (d.localVersion ?? 0) + 1,
          syncStatus: queue ? 'pending' : d.syncStatus ?? 'local-only',
        });
        if (queue) {
          await enqueueSyncOperation('document', d.id, 'upsert', database);
        }
      }
      // Also re-parent nested child folders
      const childFolders = await database.folders.where('parentId').equals(folderId).toArray();
      for (const cf of childFolders) {
        await database.folders.update(cf.id, {
          parentId: existing.parentId ?? null,
          updatedAt: now,
          localVersion: (cf.localVersion ?? 0) + 1,
          syncStatus: queue ? 'pending' : cf.syncStatus ?? 'local-only',
        });
        if (queue) {
          await enqueueSyncOperation('folder', cf.id, 'upsert', database);
        }
      }
      await database.folders.put({
        ...existing,
        deletedAt: now,
        updatedAt: now,
        localVersion: (existing.localVersion ?? 0) + 1,
        syncStatus: queue ? 'pending' : existing.syncStatus ?? 'local-only',
      });
      await database.tombstones.put({
        id: `folder:${folderId}`,
        entityType: 'folder',
        entityId: folderId,
        deletedAt: now,
        syncedAt: null,
        ownerUserId: existing.ownerUserId ?? ownerUserId,
      });
      if (queue) {
        await enqueueSyncOperation('folder', folderId, 'delete', database);
      }
    },
  );
}

export async function recordWritingActivity(
  wordsDelta: number,
  focusMinutesDelta = 0,
  database: VeilDocDatabase = db,
): Promise<void> {
  if (wordsDelta <= 0 && focusMinutesDelta <= 0) return;
  const date = new Date().toISOString().slice(0, 10);
  await database.transaction('rw', database.writingActivity, async () => {
    const existing = await database.writingActivity.get(date);
    await database.writingActivity.put({
      date,
      wordsWritten: (existing?.wordsWritten ?? 0) + Math.max(0, wordsDelta),
      sessionsCount: (existing?.sessionsCount ?? 0) + (focusMinutesDelta > 0 ? 1 : existing ? 0 : 1),
      focusMinutes: (existing?.focusMinutes ?? 0) + Math.max(0, focusMinutesDelta),
      updatedAt: Date.now(),
    });
  });
}
