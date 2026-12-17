import type { JSONContent } from '@tiptap/core';
import {
  db,
  enqueueSyncOperation,
  saveDocumentCrashSafe,
  type CustomTemplateRecord,
  type TagRecord,
  type VeilDocDatabase,
} from './db';

export const TAG_PALETTE = [
  '#3730A3',
  '#0F766E',
  '#B45309',
  '#BE123C',
  '#6D28D9',
  '#1D4ED8',
  '#3F6212',
  '#52525B',
];

export const FOLDER_COLORS = [
  '#3730A3',
  '#0F766E',
  '#B45309',
  '#BE123C',
  '#7C3AED',
  '#2563EB',
  '#15803D',
  '#52525B',
];

export async function createOrUpdateTag(
  name: string,
  color = '#3730A3',
  existingId?: string,
  database: VeilDocDatabase = db,
): Promise<TagRecord> {
  const cleanName = name.trim();
  const now = Date.now();
  const syncState = await database.syncState.get('primary');
  const ownerUserId = syncState?.userId ?? null;
  const queue = Boolean(ownerUserId);

  const id = existingId ?? crypto.randomUUID();
  const prev = existingId ? await database.tags.get(existingId) : undefined;
  const record: TagRecord = {
    id,
    name: cleanName,
    color,
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
    deletedAt: null,
    localVersion: (prev?.localVersion ?? 0) + 1,
    serverVersion: prev?.serverVersion ?? 0,
    syncStatus: queue ? 'pending' : 'local-only',
    ownerUserId: prev?.ownerUserId ?? ownerUserId,
  };

  await database.transaction('rw', [database.tags, database.syncQueue], async () => {
    await database.tags.put(record);
    if (queue) {
      await enqueueSyncOperation('tag', record.id, 'upsert', database);
    }
  });
  return record;
}

export async function deleteTagCrashSafe(
  tagId: string,
  database: VeilDocDatabase = db,
): Promise<void> {
  const now = Date.now();
  const syncState = await database.syncState.get('primary');
  const ownerUserId = syncState?.userId ?? null;
  const queue = Boolean(ownerUserId);

  await database.transaction(
    'rw',
    [database.tags, database.documents, database.syncQueue, database.syncState, database.tombstones],
    async () => {
      const tag = await database.tags.get(tagId);
      if (!tag) return;
      await database.tags.put({
        ...tag,
        deletedAt: now,
        updatedAt: now,
        localVersion: (tag.localVersion ?? 0) + 1,
        syncStatus: queue ? 'pending' : 'local-only',
      });
      await database.tombstones.put({
        id: `tag:${tagId}`,
        entityType: 'tag',
        entityId: tagId,
        deletedAt: now,
        syncedAt: null,
        ownerUserId: tag.ownerUserId ?? ownerUserId,
      });
      if (queue) {
        await enqueueSyncOperation('tag', tagId, 'delete', database);
      }

      // Remove tag name from documents referencing it
      const docs = await database.documents.toArray();
      for (const doc of docs) {
        if (doc.tags?.includes(tag.name)) {
          await saveDocumentCrashSafe(
            {
              ...doc,
              tags: doc.tags.filter((t) => t !== tag.name),
              updatedAt: now,
            },
            { database, queueForSync: queue },
          );
        }
      }
    },
  );
}

export async function updateDocumentTags(
  docId: string,
  tags: string[],
  database: VeilDocDatabase = db,
): Promise<void> {
  const doc = await database.documents.get(docId);
  if (!doc) return;
  const cleanTags = Array.from(new Set(tags.map((t) => t.trim()).filter(Boolean)));
  await saveDocumentCrashSafe(
    {
      ...doc,
      tags: cleanTags,
      updatedAt: Date.now(),
    },
    { database },
  );
}

export async function saveCustomTemplate(params: {
  label: string;
  title: string;
  category?: string;
  content: JSONContent;
}): Promise<CustomTemplateRecord> {
  const now = Date.now();
  const rec: CustomTemplateRecord = {
    id: `custom-${crypto.randomUUID()}`,
    label: params.label.trim() || 'Custom Template',
    title: params.title.trim() || 'Untitled Document',
    category: params.category?.trim() || 'My Templates',
    content: params.content,
    createdAt: now,
    updatedAt: now,
  };
  await db.templates.put(rec);
  return rec;
}

export async function deleteCustomTemplate(id: string): Promise<void> {
  await db.templates.delete(id);
}
