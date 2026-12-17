import type { JSONContent } from '@tiptap/core';
import { getSupabaseClient } from './supabaseClient';
import { getCurrentSession } from './authService';
import {
  DEFAULT_PAGE_SETUP,
  db,
  enqueueSyncOperation,
  getOrCreateDeviceMeta,
  getPreferences,
  getSyncState,
  getVaultMeta,
  savePreferences,
  updateSyncState,
  type AttachmentRecord,
  type ConflictRecord,
  type FolderRecord,
  type JournalEntryRecord,
  type StoredDocumentRecord,
  type TagRecord,
  type TimeCapsuleRecord,
} from '../storage/db';
import { toBase64, fromBase64 } from '../crypto/e2eeCore';
import { useSyncStore, useVaultStore, useWorkspaceStore } from '../state/useStores';
import {
  workerDecryptBytes,
  workerDecryptDoc,
  workerDecryptEnvelope,
  workerEncryptBytes,
  workerEncryptDoc,
  workerEncryptEnvelope,
  workerHasCryptoKey,
} from '../workers/workerClient';

export interface RemoteDeviceRecord {
  device_id: string;
  device_name: string;
  platform: string;
  app_version: string;
  last_seen_at: string;
  revoked_at: string | null;
}

let syncInFlight: Promise<void> | null = null;
let autoSyncTimer: number | null = null;

function backoffDelayMs(retryCount: number): number {
  const base = Math.min(300_000, 3_000 * Math.pow(2, Math.min(retryCount, 6)));
  return base;
}

export async function refreshSyncCounters(): Promise<void> {
  const [queueCount, unresolvedConflicts] = await Promise.all([
    db.syncQueue.count(),
    db.conflicts.filter((c) => !c.resolved).count(),
  ]);
  const store = useSyncStore.getState();
  store.setPendingCount(queueCount);
  store.setConflictCount(unresolvedConflicts);
}

export async function ensureDeviceRegistered(userId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;
  const meta = await getOrCreateDeviceMeta();

  const { data: existing, error: fetchErr } = await client
    .from('user_devices')
    .select('*')
    .eq('user_id', userId)
    .eq('device_id', meta.deviceId)
    .maybeSingle();

  if (fetchErr) {
    throw fetchErr;
  }

  if (existing?.revoked_at) {
    useSyncStore.getState().setDeviceRevoked(true);
    useSyncStore.getState().setSyncStatus('failed', 'This device was revoked. Sign in again to re-authorize.');
    return false;
  }

  const { error: upsertErr } = await client.from('user_devices').upsert(
    {
      user_id: userId,
      device_id: meta.deviceId,
      device_name: meta.deviceName,
      platform: meta.platform,
      app_version: meta.appVersion,
      last_seen_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,device_id' },
  );
  if (upsertErr) throw upsertErr;
  return true;
}

export async function listUserDevices(): Promise<RemoteDeviceRecord[]> {
  const client = getSupabaseClient();
  const session = await getCurrentSession();
  if (!client || !session) return [];

  const { data, error } = await client
    .from('user_devices')
    .select('*')
    .eq('user_id', session.user.id)
    .order('last_seen_at', { ascending: false });

  if (error) throw error;
  return (data ?? []) as RemoteDeviceRecord[];
}

export async function revokeUserDevice(deviceId: string): Promise<void> {
  const client = getSupabaseClient();
  const session = await getCurrentSession();
  if (!client || !session) throw new Error('Sign in required to revoke devices.');

  const { error } = await client
    .from('user_devices')
    .update({ revoked_at: new Date().toISOString() })
    .eq('user_id', session.user.id)
    .eq('device_id', deviceId);

  if (error) throw error;
}

export async function uploadMasterKeyHeaderIfMissing(userId: string): Promise<void> {
  const client = getSupabaseClient();
  const vaultMeta = await getVaultMeta();
  if (!client || !vaultMeta?.enabled || !vaultMeta.header) return;

  const { data: existing } = await client
    .from('user_encryption_keys')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();

  if (!existing) {
    await client.from('user_encryption_keys').insert({
      user_id: userId,
      wrapped_master_key: {
        wrappedDekByPassphrase: vaultMeta.header.wrappedDekByPassphrase,
        passphraseIv: vaultMeta.header.passphraseIv,
        wrappedDekByRecovery: vaultMeta.header.wrappedDekByRecovery,
        recoveryIv: vaultMeta.header.recoveryIv,
        keyCheckCiphertext: vaultMeta.header.keyCheckCiphertext,
        keyCheckIv: vaultMeta.header.keyCheckIv,
      },
      key_derivation_metadata: {
        version: vaultMeta.header.version,
        kdf: vaultMeta.header.kdf,
        salt: vaultMeta.header.salt,
        memorySize: vaultMeta.header.memorySize,
        iterations: vaultMeta.header.iterations,
        parallelism: vaultMeta.header.parallelism,
      },
      key_version: vaultMeta.header.version,
    });
  }
}

async function queueGuestRecordsForFirstSync(userId: string): Promise<void> {
  const syncState = await getSyncState();
  if (syncState.migratedGuestUserIds.includes(userId)) return;

  const [folders, docs, tags, journals, capsules, attachments] = await Promise.all([
    db.folders.toArray(),
    db.documents.toArray(),
    db.tags.toArray(),
    db.journalEntries.toArray(),
    db.timeCapsules.toArray(),
    db.attachments.toArray(),
  ]);

  for (const f of folders) {
    if (!f.ownerUserId) {
      await db.folders.update(f.id, { ownerUserId: userId, syncStatus: 'pending' });
      await enqueueSyncOperation('folder', f.id, f.deletedAt ? 'delete' : 'upsert');
    }
  }
  for (const t of tags) {
    if (!t.ownerUserId) {
      await db.tags.update(t.id, { ownerUserId: userId, syncStatus: 'pending' });
      await enqueueSyncOperation('tag', t.id, t.deletedAt ? 'delete' : 'upsert');
    }
  }
  for (const d of docs) {
    if (!d.ownerUserId && !d.vaultId) {
      await db.documents.update(d.id, { ownerUserId: userId, syncStatus: 'pending' });
      await enqueueSyncOperation('document', d.id, d.deletedAt ? 'delete' : 'upsert');
    }
  }
  for (const j of journals) {
    if (!j.ownerUserId) {
      await db.journalEntries.update(j.id, { ownerUserId: userId, syncStatus: 'pending' });
      await enqueueSyncOperation('journal', j.id, j.deletedAt ? 'delete' : 'upsert');
    }
  }
  for (const c of capsules) {
    if (!c.ownerUserId) {
      await db.timeCapsules.update(c.id, { ownerUserId: userId, syncStatus: 'pending' });
      await enqueueSyncOperation('capsule', c.id, c.deletedAt ? 'delete' : 'upsert');
    }
  }
  for (const a of attachments) {
    if (!a.ownerUserId && !a.vaultId) {
      await db.attachments.update(a.id, { ownerUserId: userId, syncStatus: 'pending' });
      await enqueueSyncOperation('attachment', a.id, a.deletedAt ? 'delete' : 'upsert');
    }
  }

  await updateSyncState({
    userId,
    migratedGuestUserIds: [...syncState.migratedGuestUserIds, userId],
  });
}

async function resolveDocPlainContent(doc: StoredDocumentRecord): Promise<JSONContent> {
  if (doc.encrypted && doc.iv && doc.ciphertext) {
    return workerDecryptDoc(doc.id, doc.schemaVersion || 1, doc.iv, doc.ciphertext, doc.vaultId ?? null);
  }
  return doc.plainContent ?? { type: 'doc', content: [{ type: 'paragraph' }] };
}

async function pushQueueItems(userId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const deviceMeta = await getOrCreateDeviceMeta();
  const prefs = await getPreferences();
  const selective = prefs.selectiveSyncFolderIds;
  const now = Date.now();

  const order: Record<string, number> = {
    folder: 0,
    tag: 1,
    document: 2,
    journal: 3,
    capsule: 4,
    attachment: 5,
  };

  const items = (await db.syncQueue.toArray())
    .filter((i) => i.nextRetryAt <= now)
    .sort((a, b) => (order[a.entityType] ?? 9) - (order[b.entityType] ?? 9) || a.enqueuedAt - b.enqueuedAt);

  for (const item of items) {
    try {
      await db.syncQueue.update(item.id, { status: 'in-flight' });

      if (item.entityType === 'folder') {
        const folder = await db.folders.get(item.entityId);
        if (!folder) {
          await db.syncQueue.delete(item.id);
          continue;
        }
        const enc = await workerEncryptEnvelope(`sync:folder:${folder.id}`, {
          name: folder.name,
          parentId: folder.parentId ?? null,
          color: folder.color ?? null,
          coverPattern: folder.coverPattern ?? null,
          pinned: Boolean(folder.pinned),
          isVault: Boolean(folder.isVault),
        });
        const { data, error } = await client.rpc('push_encrypted_folder', {
          p_id: folder.id,
          p_encrypted_name: JSON.stringify(enc),
          p_encrypted_metadata: { schema: 1, isVault: Boolean(folder.isVault) },
          p_expected_version: folder.serverVersion ?? 0,
          p_deleted_at: folder.deletedAt ? new Date(folder.deletedAt).toISOString() : null,
          p_device_id: deviceMeta.deviceId,
        });
        if (error) throw error;
        if (data?.status === 'ok' && data.row) {
          await db.folders.update(folder.id, {
            serverVersion: data.row.version,
            syncStatus: 'synced',
            ownerUserId: userId,
          });
          await db.syncQueue.delete(item.id);
        } else {
          await db.folders.update(folder.id, { syncStatus: 'conflict' });
          await db.syncQueue.delete(item.id);
        }
      } else if (item.entityType === 'tag') {
        const tag = await db.tags.get(item.entityId);
        if (!tag) {
          await db.syncQueue.delete(item.id);
          continue;
        }
        const enc = await workerEncryptEnvelope(`sync:tag:${tag.id}`, {
          name: tag.name,
          color: tag.color,
        });
        const { data, error } = await client.rpc('push_encrypted_tag', {
          p_id: tag.id,
          p_encrypted_payload: JSON.stringify(enc),
          p_encrypted_metadata: { schema: 1 },
          p_expected_version: tag.serverVersion ?? 0,
          p_deleted_at: tag.deletedAt ? new Date(tag.deletedAt).toISOString() : null,
          p_device_id: deviceMeta.deviceId,
        });
        if (error) throw error;
        if (data?.status === 'ok' && data.row) {
          await db.tags.update(tag.id, {
            serverVersion: data.row.version,
            syncStatus: 'synced',
            ownerUserId: userId,
          });
          await db.syncQueue.delete(item.id);
        } else {
          await db.syncQueue.delete(item.id);
        }
      } else if (item.entityType === 'document') {
        const doc = await db.documents.get(item.entityId);
        if (!doc) {
          await db.syncQueue.delete(item.id);
          continue;
        }
        // Skip documents in locked separate Private Vault or excluded by selective sync
        if (doc.vaultId) {
          await db.syncQueue.delete(item.id);
          continue;
        }
        if (selective && doc.folderId && !selective.includes(doc.folderId)) {
          await db.syncQueue.delete(item.id);
          continue;
        }

        const plainContent = await resolveDocPlainContent(doc);
        const enc = await workerEncryptEnvelope(`sync:doc:${doc.id}`, {
          title: doc.title,
          content: plainContent,
          folderId: doc.folderId ?? null,
          wordCount: doc.wordCount,
          starred: Boolean(doc.starred),
          pageSetup: doc.pageSetup ?? DEFAULT_PAGE_SETUP,
          archivedAt: doc.archivedAt ?? null,
          docType: doc.docType ?? 'note',
          tags: doc.tags ?? [],
          internalLinks: doc.internalLinks ?? [],
          journalDate: doc.journalDate ?? null,
          mood: doc.mood ?? null,
          isMilestone: Boolean(doc.isMilestone),
        });

        const { data, error } = await client.rpc('push_encrypted_document', {
          p_id: doc.id,
          p_encrypted_content: JSON.stringify(enc),
          p_encrypted_metadata: { schemaVersion: 2, wordCount: doc.wordCount },
          p_expected_version: doc.serverVersion ?? 0,
          p_deleted_at: doc.deletedAt ? new Date(doc.deletedAt).toISOString() : null,
          p_device_id: deviceMeta.deviceId,
        });
        if (error) throw error;

        if (data?.status === 'ok' && data.row) {
          await db.documents.update(doc.id, {
            serverVersion: data.row.version,
            syncStatus: 'synced',
            ownerUserId: userId,
          });
          await db.syncQueue.delete(item.id);
        } else if (data?.status === 'conflict' && data.server_row) {
          const srv = data.server_row as {
            encrypted_content: string;
            version: number;
            updated_at: string;
            last_device_id?: string | null;
          };
          const parsedEnv = JSON.parse(srv.encrypted_content) as { iv: string; ciphertext: string };
          const remote = await workerDecryptEnvelope<{ title: string; content: JSONContent }>(
            `sync:doc:${doc.id}`,
            parsedEnv.iv,
            parsedEnv.ciphertext,
          );
          const conflictRec: ConflictRecord = {
            id: `conflict:${doc.id}`,
            docId: doc.id,
            detectedAt: Date.now(),
            resolved: false,
            localTitle: doc.title,
            localContent: plainContent,
            localUpdatedAt: doc.updatedAt,
            localVersion: doc.localVersion ?? 1,
            remoteTitle: remote.title,
            remoteContent: remote.content,
            remoteUpdatedAt: new Date(srv.updated_at).getTime(),
            remoteVersion: srv.version,
            remoteDeviceId: srv.last_device_id ?? null,
          };
          await db.conflicts.put(conflictRec);
          await db.documents.update(doc.id, { syncStatus: 'conflict' });
          await db.syncQueue.delete(item.id);
        } else {
          await db.syncQueue.delete(item.id);
        }
      } else if (item.entityType === 'journal') {
        const entry = await db.journalEntries.get(item.entityId);
        if (!entry) {
          await db.syncQueue.delete(item.id);
          continue;
        }
        const enc = await workerEncryptEnvelope(`sync:journal:${entry.id}`, {
          date: entry.date,
          title: entry.title,
          mood: entry.mood,
          highlights: entry.highlights,
          gratitude: entry.gratitude,
          reflection: entry.reflection,
          docId: entry.docId ?? null,
          tags: entry.tags ?? [],
        });
        const { data, error } = await client.rpc('push_encrypted_journal', {
          p_id: entry.id,
          p_entry_date: entry.date,
          p_encrypted_content: JSON.stringify(enc),
          p_encrypted_metadata: { schema: 1 },
          p_expected_version: entry.serverVersion ?? 0,
          p_deleted_at: entry.deletedAt ? new Date(entry.deletedAt).toISOString() : null,
          p_device_id: deviceMeta.deviceId,
        });
        if (error) throw error;
        if (data?.status === 'ok' && data.row) {
          await db.journalEntries.update(entry.id, {
            serverVersion: data.row.version,
            syncStatus: 'synced',
            ownerUserId: userId,
          });
        }
        await db.syncQueue.delete(item.id);
      } else if (item.entityType === 'capsule') {
        const cap = await db.timeCapsules.get(item.entityId);
        if (!cap) {
          await db.syncQueue.delete(item.id);
          continue;
        }
        let content = cap.plainContent ?? { type: 'doc', content: [{ type: 'paragraph' }] };
        if (cap.encrypted && cap.iv && cap.ciphertext) {
          content = await workerDecryptEnvelope<JSONContent>(
            `capsule:${cap.id}`,
            cap.iv,
            cap.ciphertext,
          );
        }
        const enc = await workerEncryptEnvelope(`sync:capsule:${cap.id}`, {
          title: cap.title,
          category: cap.category,
          state: cap.state,
          openAt: cap.openAt,
          sealedAt: cap.sealedAt ?? null,
          openedAt: cap.openedAt ?? null,
          sealedDigest: cap.sealedDigest ?? null,
          content,
        });
        const { data, error } = await client.rpc('push_encrypted_capsule', {
          p_id: cap.id,
          p_open_at: new Date(cap.openAt).toISOString(),
          p_capsule_state: cap.state,
          p_encrypted_content: JSON.stringify(enc),
          p_encrypted_metadata: { schema: 1 },
          p_expected_version: cap.serverVersion ?? 0,
          p_deleted_at: cap.deletedAt ? new Date(cap.deletedAt).toISOString() : null,
          p_device_id: deviceMeta.deviceId,
        });
        if (error) throw error;
        if (data?.status === 'ok' && data.row) {
          await db.timeCapsules.update(cap.id, {
            serverVersion: data.row.version,
            syncStatus: 'synced',
            ownerUserId: userId,
          });
        }
        await db.syncQueue.delete(item.id);
      } else if (item.entityType === 'attachment') {
        const att = await db.attachments.get(item.entityId);
        if (!att || att.vaultId) {
          await db.syncQueue.delete(item.id);
          continue;
        }
        let blobPayload: { iv: string; ciphertext: string };
        if (att.encrypted && att.iv && att.ciphertext) {
          blobPayload = { iv: att.iv, ciphertext: att.ciphertext };
        } else if (att.plainData) {
          blobPayload = await workerEncryptBytes(`attachment:${att.id}`, att.plainData);
        } else {
          await db.syncQueue.delete(item.id);
          continue;
        }
        const metaEnc = await workerEncryptEnvelope(`sync:attmeta:${att.id}`, {
          name: att.name,
          mimeType: att.mimeType,
          kind: att.kind,
          durationSec: att.durationSec ?? null,
          journalId: att.journalId ?? null,
        });
        const { data, error } = await client.rpc('push_encrypted_attachment', {
          p_id: att.id,
          p_doc_id: att.docId,
          p_encrypted_blob: JSON.stringify(blobPayload),
          p_encrypted_metadata: metaEnc,
          p_size_bytes: att.sizeBytes,
          p_expected_version: att.serverVersion ?? 0,
          p_deleted_at: att.deletedAt ? new Date(att.deletedAt).toISOString() : null,
          p_device_id: deviceMeta.deviceId,
        });
        if (error) throw error;
        if (data?.status === 'ok' && data.row) {
          await db.attachments.update(att.id, {
            serverVersion: data.row.version,
            syncStatus: 'synced',
            ownerUserId: userId,
          });
        }
        await db.syncQueue.delete(item.id);
      }
    } catch (err) {
      const nextRetries = item.retryCount + 1;
      await db.syncQueue.update(item.id, {
        status: 'failed',
        retryCount: nextRetries,
        nextRetryAt: Date.now() + backoffDelayMs(nextRetries),
        lastError: err instanceof Error ? err.message : 'Sync push failed',
      });
    }
  }
}

async function pullRemoteChanges(userId: string, forceFull: boolean): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const syncState = await getSyncState();
  const since = forceFull ? null : syncState.lastPullAt;
  const tombstones = await db.tombstones.toArray();
  const tombstoneSet = new Set(tombstones.map((t) => t.id));
  const vaultEnabled = useVaultStore.getState().vaultEnabled;

  // 1. Folders
  let fQuery = client.from('folders').select('*').eq('user_id', userId);
  if (since) fQuery = fQuery.gt('updated_at', since);
  const { data: remoteFolders } = await fQuery;
  for (const rf of remoteFolders ?? []) {
    if (tombstoneSet.has(`folder:${rf.id}`)) continue;
    try {
      const env = JSON.parse(rf.encrypted_name) as { iv: string; ciphertext: string };
      const dec = await workerDecryptEnvelope<{
        name: string;
        parentId?: string | null;
        color?: string;
        coverPattern?: string;
        pinned?: boolean;
        isVault?: boolean;
      }>(`sync:folder:${rf.id}`, env.iv, env.ciphertext);
      const local = await db.folders.get(rf.id);
      if (local?.syncStatus === 'pending' || local?.syncStatus === 'conflict') continue;
      const rec: FolderRecord = {
        id: rf.id,
        name: dec.name,
        parentId: dec.parentId ?? null,
        color: dec.color,
        coverPattern: dec.coverPattern,
        pinned: dec.pinned,
        isVault: dec.isVault,
        createdAt: local?.createdAt ?? new Date(rf.updated_at).getTime(),
        updatedAt: new Date(rf.updated_at).getTime(),
        deletedAt: rf.deleted_at ? new Date(rf.deleted_at).getTime() : null,
        localVersion: rf.version,
        serverVersion: rf.version,
        syncStatus: 'synced',
        ownerUserId: userId,
      };
      await db.folders.put(rec);
    } catch {
      // Skip undecryptable folder
    }
  }

  // 2. Tags
  let tQuery = client.from('tags').select('*').eq('user_id', userId);
  if (since) tQuery = tQuery.gt('updated_at', since);
  const { data: remoteTags } = await tQuery;
  for (const rt of remoteTags ?? []) {
    if (tombstoneSet.has(`tag:${rt.id}`)) continue;
    try {
      const env = JSON.parse(rt.encrypted_payload) as { iv: string; ciphertext: string };
      const dec = await workerDecryptEnvelope<{ name: string; color: string }>(
        `sync:tag:${rt.id}`,
        env.iv,
        env.ciphertext,
      );
      const rec: TagRecord = {
        id: rt.id,
        name: dec.name,
        color: dec.color,
        createdAt: new Date(rt.updated_at).getTime(),
        updatedAt: new Date(rt.updated_at).getTime(),
        deletedAt: rt.deleted_at ? new Date(rt.deleted_at).getTime() : null,
        localVersion: rt.version,
        serverVersion: rt.version,
        syncStatus: 'synced',
        ownerUserId: userId,
      };
      await db.tags.put(rec);
    } catch {
      // Skip undecryptable tag
    }
  }

  // 3. Documents
  let dQuery = client.from('documents').select('*').eq('user_id', userId);
  if (since) dQuery = dQuery.gt('updated_at', since);
  const { data: remoteDocs } = await dQuery;
  for (const rd of remoteDocs ?? []) {
    if (tombstoneSet.has(`document:${rd.id}`)) continue;
    try {
      const env = JSON.parse(rd.encrypted_content) as { iv: string; ciphertext: string };
      const dec = await workerDecryptEnvelope<{
        title: string;
        content: JSONContent;
        folderId: string | null;
        wordCount: number;
        starred?: boolean;
        pageSetup?: StoredDocumentRecord['pageSetup'];
        archivedAt?: number | null;
        docType?: StoredDocumentRecord['docType'];
        tags?: string[];
        internalLinks?: string[];
        journalDate?: string | null;
        mood?: string | null;
        isMilestone?: boolean;
      }>(`sync:doc:${rd.id}`, env.iv, env.ciphertext);

      const local = await db.documents.get(rd.id);
      if (local?.syncStatus === 'pending' || local?.syncStatus === 'conflict') continue;

      let localRecord: StoredDocumentRecord;
      if (vaultEnabled) {
        const localEnc = await workerEncryptDoc(rd.id, 1, dec.content);
        localRecord = {
          id: rd.id,
          title: dec.title,
          createdAt: local?.createdAt ?? new Date(rd.updated_at).getTime(),
          updatedAt: new Date(rd.updated_at).getTime(),
          wordCount: dec.wordCount,
          encrypted: true,
          schemaVersion: 1,
          iv: localEnc.iv,
          ciphertext: localEnc.ciphertext,
          starred: dec.starred ?? false,
          pageSetup: dec.pageSetup ?? DEFAULT_PAGE_SETUP,
          folderId: dec.folderId ?? null,
          deletedAt: rd.deleted_at ? new Date(rd.deleted_at).getTime() : null,
          archivedAt: dec.archivedAt ?? null,
          docType: dec.docType ?? 'note',
          tags: dec.tags ?? [],
          internalLinks: dec.internalLinks ?? [],
          journalDate: dec.journalDate ?? null,
          mood: dec.mood ?? null,
          isMilestone: dec.isMilestone ?? false,
          localVersion: rd.version,
          serverVersion: rd.version,
          syncStatus: 'synced',
          ownerUserId: userId,
        };
      } else {
        localRecord = {
          id: rd.id,
          title: dec.title,
          createdAt: local?.createdAt ?? new Date(rd.updated_at).getTime(),
          updatedAt: new Date(rd.updated_at).getTime(),
          wordCount: dec.wordCount,
          encrypted: false,
          schemaVersion: 1,
          plainContent: dec.content,
          starred: dec.starred ?? false,
          pageSetup: dec.pageSetup ?? DEFAULT_PAGE_SETUP,
          folderId: dec.folderId ?? null,
          deletedAt: rd.deleted_at ? new Date(rd.deleted_at).getTime() : null,
          archivedAt: dec.archivedAt ?? null,
          docType: dec.docType ?? 'note',
          tags: dec.tags ?? [],
          internalLinks: dec.internalLinks ?? [],
          journalDate: dec.journalDate ?? null,
          mood: dec.mood ?? null,
          isMilestone: dec.isMilestone ?? false,
          localVersion: rd.version,
          serverVersion: rd.version,
          syncStatus: 'synced',
          ownerUserId: userId,
        };
      }
      await db.documents.put(localRecord);
    } catch {
      // Skip undecryptable document
    }
  }

  // 4. Journal Entries
  let jQuery = client.from('journal_entries').select('*').eq('user_id', userId);
  if (since) jQuery = jQuery.gt('updated_at', since);
  const { data: remoteJournals } = await jQuery;
  for (const rj of remoteJournals ?? []) {
    if (tombstoneSet.has(`journal:${rj.id}`)) continue;
    try {
      const env = JSON.parse(rj.encrypted_content) as { iv: string; ciphertext: string };
      const dec = await workerDecryptEnvelope<{
        date: string;
        title: string;
        mood: string;
        highlights: string;
        gratitude: string;
        reflection: string;
        docId?: string | null;
        tags?: string[];
      }>(`sync:journal:${rj.id}`, env.iv, env.ciphertext);
      const local = await db.journalEntries.get(rj.id);
      if (local?.syncStatus === 'pending') continue;
      const rec: JournalEntryRecord = {
        id: rj.id,
        date: dec.date,
        title: dec.title,
        mood: dec.mood,
        highlights: dec.highlights,
        gratitude: dec.gratitude,
        reflection: dec.reflection,
        docId: dec.docId ?? null,
        tags: dec.tags ?? [],
        createdAt: local?.createdAt ?? new Date(rj.updated_at).getTime(),
        updatedAt: new Date(rj.updated_at).getTime(),
        encrypted: false,
        deletedAt: rj.deleted_at ? new Date(rj.deleted_at).getTime() : null,
        localVersion: rj.version,
        serverVersion: rj.version,
        syncStatus: 'synced',
        ownerUserId: userId,
      };
      await db.journalEntries.put(rec);
    } catch {
      // Skip undecryptable journal entry
    }
  }

  // 5. Time Capsules
  let cQuery = client.from('time_capsules').select('*').eq('user_id', userId);
  if (since) cQuery = cQuery.gt('updated_at', since);
  const { data: remoteCapsules } = await cQuery;
  for (const rc of remoteCapsules ?? []) {
    if (tombstoneSet.has(`capsule:${rc.id}`)) continue;
    try {
      const env = JSON.parse(rc.encrypted_content) as { iv: string; ciphertext: string };
      const dec = await workerDecryptEnvelope<{
        title: string;
        category: string;
        state: TimeCapsuleRecord['state'];
        openAt: number;
        sealedAt?: number | null;
        openedAt?: number | null;
        sealedDigest?: string | null;
        content: JSONContent;
      }>(`sync:capsule:${rc.id}`, env.iv, env.ciphertext);
      const local = await db.timeCapsules.get(rc.id);
      if (local?.syncStatus === 'pending') continue;

      const localEnc = vaultEnabled
        ? await workerEncryptEnvelope(`capsule:${rc.id}`, dec.content)
        : null;
      const rec: TimeCapsuleRecord = {
        id: rc.id,
        title: dec.title,
        category: dec.category,
        state: dec.state,
        openAt: dec.openAt,
        sealedAt: dec.sealedAt ?? null,
        openedAt: dec.openedAt ?? null,
        sealedDigest: dec.sealedDigest ?? undefined,
        createdAt: local?.createdAt ?? new Date(rc.updated_at).getTime(),
        updatedAt: new Date(rc.updated_at).getTime(),
        encrypted: vaultEnabled,
        iv: localEnc?.iv,
        ciphertext: localEnc?.ciphertext,
        plainContent: vaultEnabled ? undefined : dec.content,
        deletedAt: rc.deleted_at ? new Date(rc.deleted_at).getTime() : null,
        localVersion: rc.version,
        serverVersion: rc.version,
        syncStatus: 'synced',
        ownerUserId: userId,
      };
      await db.timeCapsules.put(rec);
    } catch {
      // Skip undecryptable capsule
    }
  }

  // 6. Attachments
  let aQuery = client.from('attachments').select('*').eq('user_id', userId);
  if (since) aQuery = aQuery.gt('updated_at', since);
  const { data: remoteAttachments } = await aQuery;
  for (const ra of remoteAttachments ?? []) {
    if (tombstoneSet.has(`attachment:${ra.id}`)) continue;
    try {
      const metaEnv = ra.encrypted_metadata as { iv: string; ciphertext: string };
      const meta = await workerDecryptEnvelope<{
        name: string;
        mimeType: string;
        kind: AttachmentRecord['kind'];
        durationSec?: number | null;
        journalId?: string | null;
      }>(`sync:attmeta:${ra.id}`, metaEnv.iv, metaEnv.ciphertext);
      const blobEnv = JSON.parse(ra.encrypted_blob) as { iv: string; ciphertext: string };
      const rec: AttachmentRecord = {
        id: ra.id,
        docId: ra.doc_id ?? null,
        journalId: meta.journalId ?? null,
        name: meta.name,
        mimeType: meta.mimeType,
        sizeBytes: ra.size_bytes,
        kind: meta.kind,
        durationSec: meta.durationSec ?? undefined,
        createdAt: new Date(ra.updated_at).getTime(),
        updatedAt: new Date(ra.updated_at).getTime(),
        encrypted: true,
        iv: blobEnv.iv,
        ciphertext: blobEnv.ciphertext,
        downloadedLocally: false,
        deletedAt: ra.deleted_at ? new Date(ra.deleted_at).getTime() : null,
        localVersion: ra.version,
        serverVersion: ra.version,
        syncStatus: 'synced',
        ownerUserId: userId,
      };
      await db.attachments.put(rec);
    } catch {
      // Skip undecryptable attachment
    }
  }

  // 7. Theme Preferences Sync
  const { data: remotePref } = await client
    .from('user_preferences')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (remotePref?.preferences) {
    const localPref = await getPreferences();
    const remoteUpdated = new Date(remotePref.updated_at).getTime();
    if (remoteUpdated > localPref.updatedAt) {
      const saved = await savePreferences(remotePref.preferences);
      useWorkspaceStore.getState().setPreferences(saved);
      useWorkspaceStore.getState().setThemeMode(saved.themeMode);
      useWorkspaceStore.getState().setAccentColor(saved.accentColor);
    }
  }

  const nowIso = new Date().toISOString();
  await updateSyncState({ lastPullAt: nowIso, lastSyncedAt: Date.now(), userId });
}

export async function syncAllNow(forcePullAll = false): Promise<void> {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    const store = useSyncStore.getState();
    const client = getSupabaseClient();
    const session = await getCurrentSession();
    if (!client || !session) {
      store.setSyncStatus('local-only');
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      store.setOnline(false);
      store.setSyncStatus('offline');
      await refreshSyncCounters();
      return;
    }

    const hasKey = await workerHasCryptoKey().catch(() => false);
    if (!hasKey) {
      store.setKeyLocked(true);
      store.setSyncStatus('key-locked', 'Unlock or set up your encryption passphrase before syncing.');
      return;
    }

    store.setKeyLocked(false);
    store.setSyncStatus('syncing');

    try {
      const deviceOk = await ensureDeviceRegistered(session.user.id);
      if (!deviceOk) return;

      await uploadMasterKeyHeaderIfMissing(session.user.id);
      await queueGuestRecordsForFirstSync(session.user.id);
      await pushQueueItems(session.user.id);
      await pullRemoteChanges(session.user.id, forcePullAll);

      // Push local preferences if newer
      const prefs = await getPreferences();
      await client.from('user_preferences').upsert(
        {
          user_id: session.user.id,
          preferences: {
            themeMode: prefs.themeMode,
            accentColor: prefs.accentColor,
            editorFont: prefs.editorFont,
            editorFontSize: prefs.editorFontSize,
            editorLineHeight: prefs.editorLineHeight,
            editorWidth: prefs.editorWidth,
          },
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      );

      await refreshSyncCounters();
      const { conflictCount, pendingCount } = useSyncStore.getState();
      if (conflictCount > 0) {
        store.setSyncStatus('conflict');
      } else if (pendingCount > 0) {
        store.setSyncStatus('pending');
      } else {
        store.setSyncStatus('synced');
        store.setLastSyncedAt(Date.now());
      }
    } catch (err) {
      store.setSyncStatus('failed', err instanceof Error ? err.message : 'Sync failed');
      await refreshSyncCounters();
    }
  })().finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}

export async function resolveConflict(
  conflictId: string,
  resolution: 'local' | 'remote' | 'both',
): Promise<void> {
  const conflict = await db.conflicts.get(conflictId);
  if (!conflict) return;
  const doc = await db.documents.get(conflict.docId);
  const vaultEnabled = useVaultStore.getState().vaultEnabled;
  const now = Date.now();

  if (resolution === 'local') {
    if (doc) {
      await db.documents.update(doc.id, {
        serverVersion: conflict.remoteVersion,
        syncStatus: 'pending',
        updatedAt: now,
      });
      await enqueueSyncOperation('document', doc.id, 'upsert');
    }
  } else if (resolution === 'remote') {
    if (vaultEnabled) {
      const enc = await workerEncryptDoc(conflict.docId, 1, conflict.remoteContent);
      await db.documents.update(conflict.docId, {
        title: conflict.remoteTitle,
        iv: enc.iv,
        ciphertext: enc.ciphertext,
        serverVersion: conflict.remoteVersion,
        localVersion: conflict.remoteVersion,
        syncStatus: 'synced',
        updatedAt: conflict.remoteUpdatedAt,
      });
    } else {
      await db.documents.update(conflict.docId, {
        title: conflict.remoteTitle,
        plainContent: conflict.remoteContent,
        serverVersion: conflict.remoteVersion,
        localVersion: conflict.remoteVersion,
        syncStatus: 'synced',
        updatedAt: conflict.remoteUpdatedAt,
      });
    }
  } else if (resolution === 'both') {
    // Keep remote in original docId, create a clean local copy for user's edits
    const copyId = crypto.randomUUID();
    const copyTitle = `${conflict.localTitle || 'Untitled Document'} (Local Copy)`;
    if (vaultEnabled) {
      const encCopy = await workerEncryptDoc(copyId, 1, conflict.localContent);
      const encRemote = await workerEncryptDoc(conflict.docId, 1, conflict.remoteContent);
      await db.documents.put({
        ...(doc ?? {
          id: copyId,
          createdAt: now,
          wordCount: 0,
          encrypted: true,
          schemaVersion: 1,
        }),
        id: copyId,
        title: copyTitle,
        iv: encCopy.iv,
        ciphertext: encCopy.ciphertext,
        updatedAt: now,
        localVersion: 1,
        serverVersion: 0,
        syncStatus: 'pending',
      });
      await db.documents.update(conflict.docId, {
        title: conflict.remoteTitle,
        iv: encRemote.iv,
        ciphertext: encRemote.ciphertext,
        serverVersion: conflict.remoteVersion,
        localVersion: conflict.remoteVersion,
        syncStatus: 'synced',
        updatedAt: conflict.remoteUpdatedAt,
      });
    } else {
      await db.documents.put({
        ...(doc ?? {
          id: copyId,
          createdAt: now,
          wordCount: 0,
          encrypted: false,
          schemaVersion: 1,
        }),
        id: copyId,
        title: copyTitle,
        plainContent: conflict.localContent,
        updatedAt: now,
        localVersion: 1,
        serverVersion: 0,
        syncStatus: 'pending',
      });
      await db.documents.update(conflict.docId, {
        title: conflict.remoteTitle,
        plainContent: conflict.remoteContent,
        serverVersion: conflict.remoteVersion,
        localVersion: conflict.remoteVersion,
        syncStatus: 'synced',
        updatedAt: conflict.remoteUpdatedAt,
      });
    }
    await enqueueSyncOperation('document', copyId, 'upsert');
  }

  await db.conflicts.update(conflictId, { resolved: true });
  await refreshSyncCounters();
  await syncAllNow();
}

export async function downloadAttachmentBytes(attachment: AttachmentRecord): Promise<ArrayBuffer> {
  if (attachment.plainData) return attachment.plainData;
  if (attachment.encrypted && attachment.iv && attachment.ciphertext) {
    return workerDecryptBytes(
      `attachment:${attachment.id}`,
      attachment.iv,
      attachment.ciphertext,
      attachment.vaultId ?? null,
    );
  }
  throw new Error('Attachment binary is unavailable offline.');
}

export function startSyncScheduler(): () => void {
  if (autoSyncTimer !== null) {
    window.clearInterval(autoSyncTimer);
  }
  autoSyncTimer = window.setInterval(() => {
    void getOrCreateDeviceMeta().then((meta) => {
      if (meta.autoSyncEnabled && navigator.onLine) {
        void syncAllNow();
      }
    });
  }, 45_000);

  return () => {
    if (autoSyncTimer !== null) {
      window.clearInterval(autoSyncTimer);
      autoSyncTimer = null;
    }
  };
}

export { toBase64, fromBase64 };
