import type { JSONContent } from '@tiptap/core';
import type { StoredDocumentRecord } from '../../storage/db';
import { extractPlainTextFromJSON } from '../../storage/persistence';

const WIKI_LINK_REGEX = /\[\[([^[\]|]+?)(?:\|([^[\]]+?))?\]\]/g;

export function normalizeLinkTitle(title: string): string {
  return title.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function extractInternalLinksFromText(text: string): string[] {
  const seen = new Set<string>();
  const results: string[] = [];
  WIKI_LINK_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = WIKI_LINK_REGEX.exec(text)) !== null) {
    const rawTarget = (match[1] ?? '').trim();
    if (!rawTarget) continue;
    const key = normalizeLinkTitle(rawTarget);
    if (!seen.has(key)) {
      seen.add(key);
      results.push(rawTarget);
    }
  }
  return results;
}

export function extractInternalLinksFromJSON(doc: JSONContent | null | undefined): string[] {
  if (!doc) return [];
  const text = extractPlainTextFromJSON(doc);
  return extractInternalLinksFromText(text);
}

export interface BacklinkHit {
  docId: string;
  title: string;
  updatedAt: number;
  snippet: string;
}

export function computeBacklinks(
  targetTitle: string,
  targetDocId: string,
  allDocs: StoredDocumentRecord[],
  unlockedTextIndex: Record<string, string>,
): BacklinkHit[] {
  const targetNorm = normalizeLinkTitle(targetTitle);
  if (!targetNorm) return [];

  const hits: BacklinkHit[] = [];
  for (const doc of allDocs) {
    if (doc.deletedAt || doc.id === targetDocId) continue;
    const links = doc.internalLinks ?? [];
    const text =
      unlockedTextIndex[doc.id] ??
      (doc.plainContent ? extractPlainTextFromJSON(doc.plainContent) : '');
    const extracted = links.length > 0 ? links : extractInternalLinksFromText(text);
    const hasMatch = extracted.some((l) => normalizeLinkTitle(l) === targetNorm);
    if (!hasMatch) continue;

    // Find snippet around [[Target]]
    let snippet = '';
    if (text) {
      const idx = text.toLowerCase().indexOf(`[[${targetNorm}`);
      if (idx >= 0) {
        const start = Math.max(0, idx - 36);
        const end = Math.min(text.length, idx + targetNorm.length + 48);
        snippet = `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ')}${end < text.length ? '…' : ''}`;
      }
    }
    hits.push({
      docId: doc.id,
      title: doc.title || 'Untitled Document',
      updatedAt: doc.updatedAt,
      snippet,
    });
  }

  return hits.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function computeRelatedDocuments(
  doc: StoredDocumentRecord,
  allDocs: StoredDocumentRecord[],
): StoredDocumentRecord[] {
  const docTags = new Set((doc.tags ?? []).map((t) => t.toLowerCase()));
  const docLinks = new Set((doc.internalLinks ?? []).map(normalizeLinkTitle));
  const docTitleNorm = normalizeLinkTitle(doc.title || '');

  const scored: Array<{ doc: StoredDocumentRecord; score: number }> = [];
  for (const candidate of allDocs) {
    if (candidate.deletedAt || candidate.id === doc.id) continue;
    let score = 0;

    if (doc.folderId && candidate.folderId === doc.folderId) score += 2;
    for (const tag of candidate.tags ?? []) {
      if (docTags.has(tag.toLowerCase())) score += 3;
    }
    if (docLinks.has(normalizeLinkTitle(candidate.title || ''))) score += 5;
    if ((candidate.internalLinks ?? []).some((l) => normalizeLinkTitle(l) === docTitleNorm)) {
      score += 5;
    }

    if (score > 0) {
      scored.push({ doc: candidate, score });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || b.doc.updatedAt - a.doc.updatedAt)
    .slice(0, 6)
    .map((s) => s.doc);
}

export function rewriteWikiLinksInJSON(
  node: JSONContent,
  oldTitle: string,
  newTitle: string,
): { content: JSONContent; changed: boolean } {
  const oldNorm = normalizeLinkTitle(oldTitle);
  if (!oldNorm || oldNorm === normalizeLinkTitle(newTitle)) {
    return { content: node, changed: false };
  }

  let changed = false;
  const walk = (n: JSONContent): JSONContent => {
    const next: JSONContent = { ...n };
    if (typeof n.text === 'string' && n.text.includes('[[')) {
      const updatedText = n.text.replace(WIKI_LINK_REGEX, (full, rawTarget: string, alias?: string) => {
        if (normalizeLinkTitle(rawTarget) === oldNorm) {
          changed = true;
          return alias ? `[[${newTitle}|${alias}]]` : `[[${newTitle}]]`;
        }
        return full;
      });
      next.text = updatedText;
    }
    if (Array.isArray(n.content)) {
      next.content = n.content.map(walk);
    }
    return next;
  };

  return { content: walk(node), changed };
}
