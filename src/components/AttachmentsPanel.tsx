import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, FileText, Image as ImageIcon, Mic, Paperclip, Trash2, Upload, X } from 'lucide-react';
import { compressDeviceImageToDataUrl } from '../editor/core/imageCompression';
import { downloadAttachmentBytes } from '../services/syncService';
import { useSyncStore, useVaultStore } from '../state/useStores';
import { db, enqueueSyncOperation, type AttachmentKind, type AttachmentRecord } from '../storage/db';
import { workerEncryptBytes } from '../workers/workerClient';

interface AttachmentsPanelProps {
  open: boolean;
  docId: string | null;
  docVaultId?: string | null;
  onClose: () => void;
  onInsertImageIntoDoc?: (dataUrl: string) => void;
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB safety limit

function detectAttachmentKind(mimeType: string, name: string): AttachmentKind {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType === 'application/pdf' || name.toLowerCase().endsWith('.pdf')) return 'pdf';
  if (mimeType.startsWith('audio/')) return 'audio';
  return 'file';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const AttachmentsPanel: React.FC<AttachmentsPanelProps> = ({
  open,
  docId,
  docVaultId = null,
  onClose,
  onInsertImageIntoDoc,
}) => {
  const { vaultEnabled, unlocked, unlockedVaultIds } = useVaultStore();
  const { authUser } = useSyncStore();

  const attachments = useLiveQuery(
    () =>
      docId
        ? db.attachments.where('docId').equals(docId).filter((a) => !a.deletedAt).toArray()
        : db.attachments.filter((a) => !a.deletedAt).toArray(),
    [docId],
    [] as AttachmentRecord[],
  );

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewAtt, setPreviewAtt] = useState<AttachmentRecord | null>(null);
  const [storageUsageText, setStorageUsageText] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (navigator.storage?.estimate) {
      void navigator.storage.estimate().then((est) => {
        if (typeof est.usage === 'number' && typeof est.quota === 'number' && est.quota > 0) {
          setStorageUsageText(`${formatBytes(est.usage)} of ${formatBytes(est.quota)} used`);
        }
      });
    }
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [open, previewUrl]);

  if (!open) return null;

  const isDocVaultLocked =
    (vaultEnabled && !unlocked) || Boolean(docVaultId && !unlockedVaultIds.includes(docVaultId));

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    if (isDocVaultLocked) {
      setError('Unlock notes or Private Vault first before attaching files.');
      return;
    }

    setError(null);
    setBusy(true);
    try {
      for (const file of files) {
        if (file.size > MAX_ATTACHMENT_BYTES) {
          throw new Error(`"${file.name}" exceeds the 10 MB offline attachment limit.`);
        }
        const buffer = await file.arrayBuffer();
        const id = crypto.randomUUID();
        const now = Date.now();
        const kind = detectAttachmentKind(file.type, file.name);
        const shouldEncrypt = Boolean(docVaultId) || (vaultEnabled && unlocked);

        let rec: AttachmentRecord;
        if (shouldEncrypt) {
          const enc = await workerEncryptBytes(`attachment:${id}`, buffer, docVaultId ?? null);
          rec = {
            id,
            docId,
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            sizeBytes: file.size,
            kind,
            createdAt: now,
            updatedAt: now,
            encrypted: true,
            vaultId: docVaultId ?? null,
            iv: enc.iv,
            ciphertext: enc.ciphertext,
            downloadedLocally: true,
            deletedAt: null,
            localVersion: 1,
            serverVersion: 0,
            syncStatus: authUser && !docVaultId ? 'pending' : 'local-only',
            ownerUserId: authUser?.id ?? null,
          };
        } else {
          rec = {
            id,
            docId,
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            sizeBytes: file.size,
            kind,
            createdAt: now,
            updatedAt: now,
            encrypted: false,
            vaultId: null,
            plainData: buffer,
            downloadedLocally: true,
            deletedAt: null,
            localVersion: 1,
            serverVersion: 0,
            syncStatus: authUser ? 'pending' : 'local-only',
            ownerUserId: authUser?.id ?? null,
          };
        }

        await db.attachments.put(rec);
        if (authUser && !docVaultId) {
          await enqueueSyncOperation('attachment', id, 'upsert');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to store attachment.');
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async (att: AttachmentRecord) => {
    setError(null);
    try {
      const buf = await downloadAttachmentBytes(att);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const blob = new Blob([buf], { type: att.mimeType });
      const url = URL.createObjectURL(blob);
      setPreviewUrl(url);
      setPreviewAtt(att);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot decrypt or open attachment.');
    }
  };

  const handleDownload = async (att: AttachmentRecord) => {
    setError(null);
    try {
      const buf = await downloadAttachmentBytes(att);
      const blob = new Blob([buf], { type: att.mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = att.name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const handleInsertImage = async (att: AttachmentRecord) => {
    if (!onInsertImageIntoDoc) return;
    try {
      const buf = await downloadAttachmentBytes(att);
      const file = new File([buf], att.name, { type: att.mimeType });
      const dataUrl = await compressDeviceImageToDataUrl(file);
      onInsertImageIntoDoc(dataUrl);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not insert image.');
    }
  };

  const handleDelete = async (att: AttachmentRecord) => {
    const now = Date.now();
    await db.transaction('rw', [db.attachments, db.tombstones, db.syncQueue], async () => {
      await db.attachments.update(att.id, {
        deletedAt: now,
        updatedAt: now,
        localVersion: (att.localVersion ?? 0) + 1,
        syncStatus: authUser && !att.vaultId ? 'pending' : 'local-only',
      });
      await db.tombstones.put({
        id: `attachment:${att.id}`,
        entityType: 'attachment',
        entityId: att.id,
        deletedAt: now,
        syncedAt: null,
        ownerUserId: att.ownerUserId ?? null,
      });
      if (authUser && !att.vaultId) {
        await enqueueSyncOperation('attachment', att.id, 'delete');
      }
    });
    if (previewAtt?.id === att.id) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      setPreviewAtt(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/65 p-4">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col border border-neutral-900 dark:border-neutral-700 bg-[var(--silo-surface)] p-5 text-xs">
        <div className="flex items-center justify-between border-b border-[var(--silo-border)] pb-3">
          <div className="flex items-center gap-2">
            <Paperclip className="w-4 h-4 text-[var(--silo-accent)]" />
            <div>
              <h2 className="text-base font-bold text-[var(--silo-ink)]">
                {docId ? 'Document Attachments' : 'All Attachments'}
              </h2>
              {storageUsageText && (
                <p className="text-[11px] font-mono text-[var(--silo-muted)]">
                  Local Storage: {storageUsageText}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[var(--silo-muted)] hover:text-[var(--silo-ink)] cursor-pointer"
            aria-label="Close attachments"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-3 flex items-center justify-between gap-3">
          <label className="inline-flex items-center gap-1.5 silo-accent-bg px-3.5 py-2 font-semibold text-white cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>{busy ? 'Encrypting & Saving...' : 'Attach Files (max 10 MB)'}</span>
            <input
              type="file"
              multiple
              disabled={busy || isDocVaultLocked}
              onChange={(e) => void handleUploadFiles(e)}
              className="hidden"
            />
          </label>
          <span className="text-[11px] text-[var(--silo-muted)]">
            Images, PDFs, audio, and reference files stored offline.
          </span>
        </div>

        {error && <p className="mt-3 text-rose-600">{error}</p>}

        <div className="mt-4 flex-1 overflow-y-auto space-y-2">
          {attachments.length === 0 ? (
            <div className="border border-dashed border-[var(--silo-border)] py-10 text-center text-[var(--silo-muted)]">
              No attachments linked to this note yet.
            </div>
          ) : (
            attachments.map((att) => (
              <div
                key={att.id}
                className="flex flex-wrap items-center justify-between gap-2 border border-[var(--silo-border)] p-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {att.kind === 'image' ? (
                    <ImageIcon className="w-4 h-4 text-[var(--silo-accent)] shrink-0" />
                  ) : att.kind === 'audio' ? (
                    <Mic className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <FileText className="w-4 h-4 text-[var(--silo-muted)] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-[var(--silo-ink)] truncate">{att.name}</div>
                    <div className="text-[11px] font-mono text-[var(--silo-muted)]">
                      {formatBytes(att.sizeBytes)} · {att.encrypted ? 'Encrypted AES-GCM' : 'Local'}
                      {att.durationSec ? ` · ${att.durationSec}s` : ''}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {(att.kind === 'image' || att.kind === 'pdf' || att.kind === 'audio') && (
                    <button
                      type="button"
                      onClick={() => void handlePreview(att)}
                      className="border border-[var(--silo-border)] px-2.5 py-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                    >
                      Preview
                    </button>
                  )}
                  {att.kind === 'image' && onInsertImageIntoDoc && (
                    <button
                      type="button"
                      onClick={() => void handleInsertImage(att)}
                      className="border border-[var(--silo-border)] px-2.5 py-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                    >
                      Insert in Note
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDownload(att)}
                    className="border border-[var(--silo-border)] p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                    title="Download file"
                    aria-label="Download attachment"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(att)}
                    className="border border-[var(--silo-border)] p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                    title="Remove attachment"
                    aria-label="Delete attachment"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {previewAtt && previewUrl && (
          <div className="mt-4 border-t border-[var(--silo-border)] pt-3">
            <div className="flex items-center justify-between mb-2">
              <span className="font-semibold text-[var(--silo-ink)] truncate">
                Preview: {previewAtt.name}
              </span>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewUrl);
                  setPreviewUrl(null);
                  setPreviewAtt(null);
                }}
                className="text-[11px] text-[var(--silo-muted)] hover:text-[var(--silo-ink)] cursor-pointer"
              >
                Close Preview
              </button>
            </div>
            {previewAtt.kind === 'image' && (
              <img
                src={previewUrl}
                alt={previewAtt.name}
                className="max-h-56 mx-auto object-contain border border-[var(--silo-border)]"
              />
            )}
            {previewAtt.kind === 'audio' && (
              <audio src={previewUrl} controls className="w-full" />
            )}
            {previewAtt.kind === 'pdf' && (
              <iframe
                src={previewUrl}
                title={previewAtt.name}
                className="w-full h-56 border border-[var(--silo-border)]"
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
