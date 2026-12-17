import type { JSONContent } from '@tiptap/core';

export interface StoragePersistenceInfo {
  persisted: boolean;
  usageBytes: number;
  quotaBytes: number;
  isSafariTabRisk: boolean;
  isStandalone: boolean;
}

export function detectSafariTabMode(): { isSafariTabRisk: boolean; isStandalone: boolean } {
  if (typeof window === 'undefined') {
    return { isSafariTabRisk: false, isStandalone: false };
  }

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  const ua = window.navigator.userAgent;
  const isSafari =
    /Safari/i.test(ua) &&
    !/Chrome|Chromium|CriOS|FxiOS|EdgiOS|Edg|OPR|Firefox/i.test(ua);

  return {
    isSafariTabRisk: isSafari && !isStandalone,
    isStandalone,
  };
}

export async function requestAndInspectStorage(): Promise<StoragePersistenceInfo> {
  const { isSafariTabRisk, isStandalone } = detectSafariTabMode();
  let persisted = false;
  let usageBytes = 0;
  let quotaBytes = 0;

  try {
    if (navigator.storage?.persisted) {
      persisted = await navigator.storage.persisted();
      if (!persisted && navigator.storage.persist) {
        persisted = await navigator.storage.persist();
      }
    }
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      usageBytes = est.usage ?? 0;
      quotaBytes = est.quota ?? 0;
    }
  } catch {
    // Graceful fallback if storage API is restricted
  }

  return {
    persisted,
    usageBytes,
    quotaBytes,
    isSafariTabRisk,
    isStandalone,
  };
}

export function extractPlainTextFromJSON(node: JSONContent | undefined): string {
  if (!node) return '';
  if (node.type === 'text') return node.text ?? '';
  if (!node.content || node.content.length === 0) return '';
  const parts: string[] = [];
  for (const child of node.content) {
    parts.push(extractPlainTextFromJSON(child));
  }
  const joiner = node.type === 'doc' || node.type === 'bulletList' || node.type === 'orderedList' ? '\n' : '';
  return parts.join(joiner);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
