import type { JSONContent } from '@tiptap/core';
import { extractInternalLinksFromJSON } from '../editor/links/linkUtils';
import {
  db,
  isQuotaExceededError,
  recordWritingActivity,
  saveDocumentCrashSafe,
  type DocumentKind,
  type DocumentPageSetup,
} from './db';
import { workerEncryptDoc } from '../workers/workerClient';

export interface AutosavePayload {
  docId: string;
  title: string;
  createdAt: number;
  wordCount: number;
  content: JSONContent;
  encrypted: boolean;
  starred?: boolean;
  pageSetup?: DocumentPageSetup;
  folderId?: string | null;
  vaultId?: string | null;
  tags?: string[];
  docType?: DocumentKind;
  archivedAt?: number | null;
}

type SaveListener = (status: 'saving' | 'saved' | 'error', errorMessage?: string) => void;
type SavedCallback = (docId: string) => void;

const IDLE_DEBOUNCE_MS = 1200;
const MAX_WAIT_MS = 5000;

export class AutosaveController {
  private idleTimer: number | null = null;
  private maxWaitTimer: number | null = null;
  private pending: AutosavePayload | null = null;
  private inflight: Promise<void> | null = null;
  private listener: SaveListener | null = null;
  private onSavedHook: SavedCallback | null = null;

  setListener(listener: SaveListener | null) {
    this.listener = listener;
  }

  setOnSavedHook(cb: SavedCallback | null) {
    this.onSavedHook = cb;
  }

  schedule(payload: AutosavePayload) {
    this.pending = payload;

    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
    }
    this.idleTimer = window.setTimeout(() => {
      void this.flush();
    }, IDLE_DEBOUNCE_MS);

    if (this.maxWaitTimer === null) {
      this.maxWaitTimer = window.setTimeout(() => {
        void this.flush();
      }, MAX_WAIT_MS);
    }
  }

  cancel() {
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.maxWaitTimer !== null) {
      window.clearTimeout(this.maxWaitTimer);
      this.maxWaitTimer = null;
    }
    this.pending = null;
  }

  async flush(): Promise<void> {
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.maxWaitTimer !== null) {
      window.clearTimeout(this.maxWaitTimer);
      this.maxWaitTimer = null;
    }

    const payload = this.pending;
    if (!payload) return;
    this.pending = null;

    if (this.inflight) {
      await this.inflight;
    }

    this.listener?.('saving');

    const run = async () => {
      try {
        const schemaVersion = 1;
        const now = Date.now();
        const existing = await db.documents.get(payload.docId);
        const prevWords = existing?.wordCount ?? 0;
        const wordsDelta = Math.max(0, payload.wordCount - prevWords);
        const internalLinks = extractInternalLinksFromJSON(payload.content);

        if (payload.encrypted) {
          const { iv, ciphertext } = await workerEncryptDoc(
            payload.docId,
            schemaVersion,
            payload.content,
            payload.vaultId ?? existing?.vaultId ?? null,
          );
          await saveDocumentCrashSafe({
            id: payload.docId,
            title: payload.title,
            createdAt: payload.createdAt,
            updatedAt: now,
            wordCount: payload.wordCount,
            encrypted: true,
            schemaVersion,
            iv,
            ciphertext,
            starred: payload.starred,
            pageSetup: payload.pageSetup,
            folderId: payload.folderId,
            vaultId: payload.vaultId ?? existing?.vaultId ?? null,
            tags: payload.tags ?? existing?.tags ?? [],
            docType: payload.docType ?? existing?.docType ?? 'note',
            archivedAt: payload.archivedAt !== undefined ? payload.archivedAt : existing?.archivedAt ?? null,
            internalLinks,
            encryptionMetadata: {
              algorithm: 'AES-256-GCM',
              keyVersion: 1,
              vaultId: payload.vaultId ?? existing?.vaultId ?? null,
            },
          });
        } else {
          await saveDocumentCrashSafe({
            id: payload.docId,
            title: payload.title,
            createdAt: payload.createdAt,
            updatedAt: now,
            wordCount: payload.wordCount,
            encrypted: false,
            schemaVersion,
            plainContent: payload.content,
            starred: payload.starred,
            pageSetup: payload.pageSetup,
            folderId: payload.folderId,
            vaultId: payload.vaultId ?? existing?.vaultId ?? null,
            tags: payload.tags ?? existing?.tags ?? [],
            docType: payload.docType ?? existing?.docType ?? 'note',
            archivedAt: payload.archivedAt !== undefined ? payload.archivedAt : existing?.archivedAt ?? null,
            internalLinks,
          });
        }

        if (wordsDelta > 0) {
          await recordWritingActivity(wordsDelta, 0).catch(() => {});
        }

        this.listener?.('saved');
        this.onSavedHook?.(payload.docId);
      } catch (err) {
        if (isQuotaExceededError(err)) {
          this.listener?.(
            'error',
            'Device storage is full. Download a Safe Backup file right away.',
          );
        } else {
          this.listener?.(
            'error',
            err instanceof Error ? err.message : 'Save failed — download a Safe Backup file.',
          );
        }
      }
    };

    this.inflight = run();
    await this.inflight;
    this.inflight = null;

    if (this.pending) {
      await this.flush();
    }
  }
}

export const autosaveController = new AutosaveController();
