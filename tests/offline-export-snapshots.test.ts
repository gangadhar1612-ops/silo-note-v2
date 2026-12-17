import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAGE_SETUP,
  VeilDocDatabase,
  purgeExpiredTrash,
  saveDocumentCrashSafe,
  toggleStarDocument,
} from '../src/storage/db';
import {
  buildPdfMakeDefinition,
  serializeToDocxBuffer,
  serializeToHtml,
  serializeToMarkdown,
  serializeToPlainText,
  serializeToRtf,
} from '../src/storage/documentFormats';
import {
  markdownToHtml,
  plainTextToTipTapContent,
  sanitizeImportedHtml,
} from '../src/storage/documentImport';
import { createDocumentSnapshot, listDocumentSnapshots } from '../src/storage/snapshots';

const SAMPLE_DOC: JSONContent = {
  type: 'doc',
  content: [
    {
      type: 'heading',
      attrs: { level: 1 },
      content: [{ type: 'text', text: 'Quarterly Review' }],
    },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'This note stays ' },
        { type: 'text', marks: [{ type: 'bold' }], text: 'strictly offline' },
        { type: 'text', text: ' on your device.' },
      ],
    },
    {
      type: 'taskList',
      content: [
        {
          type: 'taskItem',
          attrs: { checked: true },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Verify backups' }] }],
        },
      ],
    },
  ],
};

describe('Offline document serialization, DOCX/PDF/MD/HTML/RTF & import sanitization', () => {
  it('serializes rich-text JSON to Plain Text, Markdown, HTML, RTF, and valid PDF definitions', () => {
    const txt = serializeToPlainText('Private Memo', SAMPLE_DOC);
    expect(txt).toContain('Private Memo');
    expect(txt).toContain('# Quarterly Review');
    expect(txt).toContain('[x] Verify backups');

    const md = serializeToMarkdown('Private Memo', SAMPLE_DOC);
    expect(md).toContain('# Private Memo');
    expect(md).toContain('**strictly offline**');
    expect(md).toContain('- [x] Verify backups');

    const html = serializeToHtml('Private Memo', SAMPLE_DOC);
    expect(html).toContain('<title>Private Memo</title>');
    expect(html).toContain('<strong>strictly offline</strong>');

    const rtf = serializeToRtf('Private Memo', SAMPLE_DOC);
    expect(rtf.startsWith('{\\rtf1')).toBe(true);
    expect(rtf).toContain('Quarterly Review');

    const pdfDef = buildPdfMakeDefinition('Private Memo', SAMPLE_DOC, {
      background: 'warm',
      margins: 'narrow',
    });
    expect(pdfDef.pageMargins).toEqual([36, 36, 36, 36]);
    expect(Array.isArray(pdfDef.content)).toBe(true);
  });

  it('produces a valid ZIP-header DOCX ArrayBuffer offline', async () => {
    const buf = await serializeToDocxBuffer('Private Memo', SAMPLE_DOC, DEFAULT_PAGE_SETUP);
    expect(buf.byteLength).toBeGreaterThan(500);
    const bytes = new Uint8Array(buf);
    // DOCX is a ZIP archive starting with 'PK' (0x50, 0x4B)
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
  });

  it('converts Markdown and plain text safely and strips dangerous HTML tags', () => {
    const parsedMd = markdownToHtml('# Meeting Notes\n\n- [ ] Call **Alice**\n');
    expect(parsedMd.title).toBe('Meeting Notes');
    expect(parsedMd.html).toContain('<strong>Alice</strong>');
    expect(parsedMd.html).toContain('data-type="taskList"');

    const plainDoc = plainTextToTipTapContent('Line one\n\nLine three');
    expect(plainDoc.content).toHaveLength(3);

    const sanitized = sanitizeImportedHtml(
      '<body><p>Hello</p><script>alert(1)</script><iframe src="https://evil.example"></iframe></body>',
    );
    expect(sanitized).toContain('<p>Hello</p>');
    expect(sanitized).not.toContain('<script');
    expect(sanitized).not.toContain('<iframe');
  });
});

describe('VeilDocDatabase v4 starring, snapshots, and 7-day trash purge', () => {
  it('saves documents, toggles stars, tracks snapshots, and purges expired trash cleanly', async () => {
    const testDb = new VeilDocDatabase(`TestOfflineDB_${crypto.randomUUID()}`);
    const now = Date.now();

    await saveDocumentCrashSafe(
      {
        id: 'doc-fresh',
        title: 'Fresh Draft',
        createdAt: now,
        updatedAt: now,
        wordCount: 5,
        encrypted: false,
        schemaVersion: 1,
        plainContent: SAMPLE_DOC,
      },
      { database: testDb },
    );

    const starredNow = await toggleStarDocument('doc-fresh', testDb);
    expect(starredNow).toBe(true);
    const freshAfterStar = await testDb.documents.get('doc-fresh');
    expect(freshAfterStar?.starred).toBe(true);

    await createDocumentSnapshot(
      {
        docId: 'doc-fresh',
        title: 'Fresh Draft',
        wordCount: 5,
        content: SAMPLE_DOC,
        encrypted: false,
        isManual: true,
      },
      testDb,
    );
    const freshSnaps = await listDocumentSnapshots('doc-fresh', true, testDb);
    expect(freshSnaps).toHaveLength(1);
    expect(freshSnaps[0].title).toBe('Fresh Draft');

    const eightDaysAgo = now - 8 * 24 * 60 * 60 * 1000;
    await saveDocumentCrashSafe(
      {
        id: 'doc-expired',
        title: 'Old Trashed Note',
        createdAt: eightDaysAgo,
        updatedAt: eightDaysAgo,
        deletedAt: eightDaysAgo,
        wordCount: 3,
        encrypted: false,
        schemaVersion: 1,
        plainContent: SAMPLE_DOC,
      },
      { database: testDb },
    );
    await createDocumentSnapshot(
      {
        docId: 'doc-expired',
        title: 'Old Trashed Note',
        wordCount: 3,
        content: SAMPLE_DOC,
        encrypted: false,
        isManual: false,
      },
      testDb,
    );

    const purgedCount = await purgeExpiredTrash(7, testDb);
    expect(purgedCount).toBe(1);
    expect(await testDb.documents.get('doc-expired')).toBeUndefined();
    expect(await testDb.snapshots.where('docId').equals('doc-expired').count()).toBe(0);
    expect(await testDb.documents.get('doc-fresh')).toBeDefined();

    await testDb.delete();
  });
});

describe('Strict CSP & zero-tracker optional sync boundary invariants', () => {
  it('enforces scoped CSP in index.html without third-party trackers or hardcoded secrets', () => {
    const root = resolve(process.cwd());
    const indexHtml = readFileSync(resolve(root, 'index.html'), 'utf-8');
    const supabaseClient = readFileSync(resolve(root, 'src/services/supabaseClient.ts'), 'utf-8');

    expect(indexHtml).toContain("connect-src 'self' https://*.supabase.co wss://*.supabase.co");
    expect(indexHtml).not.toMatch(/google-analytics|googletagmanager|segment\.com|mixpanel/i);
    expect(supabaseClient).not.toMatch(/service_role/i);
  });
});
