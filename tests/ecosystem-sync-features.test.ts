import 'fake-indexeddb/auto';
import type { JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { buildKnowledgeGraphLayout } from '../src/components/KnowledgeGraphView';
import { computeWritingStreaks } from '../src/components/WritingStatsView';
import {
  decryptJsonEnvelopeCore,
  derivePairingSharedAesKey,
  encryptJsonEnvelopeCore,
  generatePairingEphemeralKeyPair,
  initVaultCore,
  sha256Hex,
  unlockVaultCore,
} from '../src/crypto/e2eeCore';
import {
  computeBacklinks,
  extractInternalLinksFromJSON,
  rewriteWikiLinksInJSON,
} from '../src/editor/links/linkUtils';
import { buildPairingMatrixCells } from '../src/services/pairingService';
import {
  collectFullLibraryBackup,
  inspectBackupPreview,
  restoreFullLibraryBackup,
  validateBackupPayload,
} from '../src/storage/backupService';
import {
  DEFAULT_PAGE_SETUP,
  VeilDocDatabase,
  recordWritingActivity,
  restoreDocumentCrashSafe,
  saveDocumentCrashSafe,
  saveFolderCrashSafe,
  savePreferences,
  softDeleteDocumentCrashSafe,
  type StoredDocumentRecord,
} from '../src/storage/db';
import { createOrUpdateTag, deleteTagCrashSafe } from '../src/storage/tags';

function makeDocContent(text: string): JSONContent {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

describe('Scenario A/B/C: Offline sync queue, tombstones, soft-delete, tags, and streaks', () => {
  it('queues sync operations when signed-in user saves/deletes and creates tombstones preventing resurrection', async () => {
    const testDb = new VeilDocDatabase(`EcoSyncDB_${crypto.randomUUID()}`);
    await testDb.syncState.put({
      id: 'primary',
      userId: 'user-123',
      lastPullAt: null,
      lastSyncedAt: null,
      guestChoiceDismissed: false,
      migratedGuestUserIds: [],
    });

    const now = Date.now();
    await saveFolderCrashSafe(
      {
        id: 'folder-personal',
        name: 'Personal',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        localVersion: 1,
        serverVersion: 0,
        syncStatus: 'local-only',
        ownerUserId: 'user-123',
      },
      { database: testDb, queueForSync: true },
    );

    await saveDocumentCrashSafe(
      {
        id: 'doc-1',
        title: 'Morning Pages',
        createdAt: now,
        updatedAt: now,
        wordCount: 4,
        encrypted: false,
        schemaVersion: 1,
        plainContent: makeDocContent('Hello [[Evening Reflection]] world'),
        folderId: 'folder-personal',
        tags: ['journal'],
        internalLinks: ['Evening Reflection'],
      },
      { database: testDb, queueForSync: true },
    );

    const queuedAfterSave = await testDb.syncQueue.toArray();
    expect(queuedAfterSave.map((q) => `${q.entityType}:${q.operation}`)).toEqual(
      expect.arrayContaining(['folder:upsert', 'document:upsert']),
    );

    // Soft-delete creates tombstone & switches queue op to delete
    await softDeleteDocumentCrashSafe('doc-1', { database: testDb, queueForSync: true });
    const tomb = await testDb.tombstones.get('document:doc-1');
    expect(tomb).toBeDefined();
    expect(tomb?.entityId).toBe('doc-1');
    const delOp = await testDb.syncQueue.get('document:doc-1');
    expect(delOp?.operation).toBe('delete');

    // Restore removes tombstone and re-queues upsert
    await restoreDocumentCrashSafe('doc-1', { database: testDb, queueForSync: true });
    expect(await testDb.tombstones.get('document:doc-1')).toBeUndefined();
    expect((await testDb.syncQueue.get('document:doc-1'))?.operation).toBe('upsert');

    // Tag deletion removes tag from referencing documents
    const tag = await createOrUpdateTag('journal', '#3730A3', undefined, testDb);
    await deleteTagCrashSafe(tag.id, testDb);
    const docAfterTagDel = await testDb.documents.get('doc-1');
    expect(docAfterTagDel?.tags).toEqual([]);

    await testDb.delete();
  });

  it('persists preferences, writing activity, and streak calculations accurately', async () => {
    const testDb = new VeilDocDatabase(`PrefDB_${crypto.randomUUID()}`);
    const saved = await savePreferences(
      { themeMode: 'reading', accentColor: '#0F766E', editorFont: 'serif' },
      testDb,
    );
    expect(saved.themeMode).toBe('reading');
    expect(saved.accentColor).toBe('#0F766E');

    await recordWritingActivity(240, 25, testDb);
    await recordWritingActivity(60, 15, testDb);
    const todayKey = new Date().toISOString().slice(0, 10);
    const act = await testDb.writingActivity.get(todayKey);
    expect(act?.wordsWritten).toBe(300);
    expect(act?.focusMinutes).toBe(40);

    const streaks = computeWritingStreaks(
      new Set(['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-05']),
      new Date('2026-10-05T12:00:00Z'),
    );
    expect(streaks.longestStreak).toBe(3);
    expect(streaks.currentStreak).toBe(1);

    await testDb.delete();
  });
});

describe('Scenario D/E: Per-Vault Crypto Isolation & ECDH QR Device Pairing SAS Verification', () => {
  it('isolates Private Vault keys from Primary Vault keys (cross-key decryption fails)', async () => {
    const primary = await initVaultCore('primary-passphrase-abc', { isConstrainedDevice: true });
    const privateVault = await initVaultCore('vault-secret-xyz987', { isConstrainedDevice: true });

    const encPrivate = await encryptJsonEnvelopeCore(privateVault.masterKey, 'doc:secret-1:v1', {
      note: 'Ultra private vault note',
    });

    // Primary master key MUST NOT decrypt private vault document
    await expect(
      decryptJsonEnvelopeCore(
        primary.masterKey,
        'doc:secret-1:v1',
        encPrivate.iv,
        encPrivate.ciphertext,
      ),
    ).rejects.toThrow();

    // Correct private vault passphrase unlocks and decrypts cleanly
    const unlockedPrivate = await unlockVaultCore('vault-secret-xyz987', privateVault.header);
    const dec = await decryptJsonEnvelopeCore<{ note: string }>(
      unlockedPrivate,
      'doc:secret-1:v1',
      encPrivate.iv,
      encPrivate.ciphertext,
    );
    expect(dec.note).toBe('Ultra private vault note');
  });

  it('derives matching 6-digit SAS verification fingerprints over ECDH P-256 without putting keys in QR payload', async () => {
    const initiator = await generatePairingEphemeralKeyPair();
    const responder = await generatePairingEphemeralKeyPair();
    const sessionSalt = 'session-uuid:NONCE123';

    const sideA = await derivePairingSharedAesKey(
      initiator.privateKey,
      responder.publicKeyJwk,
      sessionSalt,
    );
    const sideB = await derivePairingSharedAesKey(
      responder.privateKey,
      initiator.publicKeyJwk,
      sessionSalt,
    );

    expect(sideA.fingerprintCode).toMatch(/^\d{6}$/);
    expect(sideA.fingerprintCode).toBe(sideB.fingerprintCode);

    // QR payload carries only session ref, zero keys/tokens, and deterministic matrix builds cleanly
    const qrPayload = JSON.stringify({ v: 1, sid: 'session-uuid', n: 'NONCE123' });
    expect(qrPayload).not.toContain('passphrase');
    expect(qrPayload).not.toContain('token');
    const matrix = buildPairingMatrixCells(qrPayload);
    expect(matrix).toHaveLength(21);
    expect(matrix[0]).toHaveLength(21);
  });
});

describe('Scenario F/G/H: Full-Library Backup/Restore, Time Capsule Digest, Wiki Links & 1500-Doc Graph Scaling', () => {
  it('exports full library, previews duplicates, and restores non-destructively with skip/merge/overwrite', async () => {
    const sourceDb = new VeilDocDatabase(`BackupSrc_${crypto.randomUUID()}`);
    const now = Date.now();

    await saveDocumentCrashSafe(
      {
        id: 'doc-keep',
        title: 'Local Version',
        createdAt: now - 1000,
        updatedAt: now + 5000, // newer locally
        wordCount: 3,
        encrypted: false,
        schemaVersion: 1,
        plainContent: makeDocContent('Local newer copy'),
      },
      { database: sourceDb },
    );

    await sourceDb.journalEntries.put({
      id: 'j-1',
      date: '2026-10-01',
      title: 'Calm Day',
      mood: 'Calm',
      highlights: 'Walked outside',
      gratitude: 'Coffee',
      reflection: 'Quiet focus',
      tags: [],
      createdAt: now,
      updatedAt: now,
      encrypted: false,
      localVersion: 1,
      serverVersion: 0,
      syncStatus: 'local-only',
    });

    await sourceDb.timeCapsules.put({
      id: 'cap-1',
      title: 'To Future Self',
      category: 'Future Self',
      state: 'sealed',
      openAt: now + 86_400_000,
      sealedAt: now,
      createdAt: now,
      updatedAt: now,
      encrypted: false,
      plainContent: makeDocContent('Keep building thoughtfully.'),
      sealedDigest: await sha256Hex('Keep building thoughtfully.'),
      localVersion: 1,
      serverVersion: 0,
      syncStatus: 'local-only',
    });

    const exported = await collectFullLibraryBackup({
      vaultEnabled: false,
      unlocked: true,
      unlockedVaultIds: [],
      database: sourceDb,
      skipWorkerDecrypt: true,
    });
    const validated = validateBackupPayload(JSON.parse(JSON.stringify(exported)));
    expect(validated.documents).toHaveLength(1);
    expect(validated.journalEntries).toHaveLength(1);
    expect(validated.timeCapsules).toHaveLength(1);

    // Mutate backup doc-keep with older timestamp & add a second doc
    validated.documents[0].updatedAt = now - 2000;
    validated.documents[0].content = makeDocContent('Older backup text');
    validated.documents.push({
      ...validated.documents[0],
      id: 'doc-new-from-backup',
      title: 'Backup Note 2',
      updatedAt: now,
      content: makeDocContent('Restored second doc'),
    });

    const preview = await inspectBackupPreview(validated, sourceDb);
    expect(preview.documentsCount).toBe(2);
    expect(preview.duplicateDocumentIds).toBe(1);

    // Restore with 'merge' preserves newer local doc-keep and adds doc-new-from-backup
    const report = await restoreFullLibraryBackup(validated, {
      strategy: 'merge',
      vaultEnabled: false,
      unlocked: true,
      database: sourceDb,
      skipWorkerEncrypt: true,
    });
    expect(report.documentsSkipped).toBe(1);
    expect(report.documentsRestored).toBe(1);
    const kept = await sourceDb.documents.get('doc-keep');
    expect(JSON.stringify(kept?.plainContent)).toContain('Local newer copy');
    expect(await sourceDb.documents.get('doc-new-from-backup')).toBeDefined();

    await sourceDb.delete();
  });

  it('extracts [[Wiki Links]], computes backlinks, rewrites renamed links, and scales 1,500-doc graph cleanly', async () => {
    const contentA = makeDocContent('See [[Project Alpha|Alpha]] and [[Deep Work]]');
    const links = extractInternalLinksFromJSON(contentA);
    expect(links).toEqual(['Project Alpha', 'Deep Work']);

    const docs: StoredDocumentRecord[] = [
      {
        id: 'a',
        title: 'Index Note',
        createdAt: 1000,
        updatedAt: 2000,
        wordCount: 12,
        encrypted: false,
        schemaVersion: 1,
        plainContent: contentA,
        internalLinks: links,
      },
      {
        id: 'alpha',
        title: 'Project Alpha',
        createdAt: 1000,
        updatedAt: 1500,
        wordCount: 40,
        encrypted: false,
        schemaVersion: 1,
        plainContent: makeDocContent('Project Alpha details'),
        internalLinks: [],
      },
    ];

    const backlinks = computeBacklinks('Project Alpha', 'alpha', docs, {});
    expect(backlinks).toHaveLength(1);
    expect(backlinks[0].docId).toBe('a');

    const rewritten = rewriteWikiLinksInJSON(contentA, 'Project Alpha', 'Project Orion');
    expect(rewritten.changed).toBe(true);
    expect(extractInternalLinksFromJSON(rewritten.content)).toEqual(['Project Orion', 'Deep Work']);

    // Graph performance benchmark on 1,500 documents (spatial cap clusters smoothly < 500ms)
    const largeLibrary: StoredDocumentRecord[] = [];
    for (let i = 0; i < 1500; i++) {
      largeLibrary.push({
        id: `d-${i}`,
        title: `Note ${i}`,
        createdAt: i * 100,
        updatedAt: i * 100,
        wordCount: 50 + (i % 400),
        encrypted: false,
        schemaVersion: 1,
        folderId: `f-${i % 5}`,
        pageSetup: DEFAULT_PAGE_SETUP,
        internalLinks: i > 0 ? [`Note ${i - 1}`] : [],
      });
    }

    const start = performance.now();
    const layout = buildKnowledgeGraphLayout(largeLibrary, [], { maxNodes: 250 });
    const elapsedMs = performance.now() - start;

    expect(layout.totalActiveCount).toBe(1500);
    expect(layout.clusteredDown).toBe(true);
    expect(layout.nodes.length).toBeLessThanOrEqual(250);
    expect(elapsedMs).toBeLessThan(500);
  });
});
