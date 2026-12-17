import React, { useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import { AlertTriangle, Code, Download, FileJson, FileText, Lock, Upload, X } from 'lucide-react';
import { useVaultStore, usePrivacyStore } from '../state/useStores';
import {
  collectFullLibraryBackup,
  exportEncryptedPrivdocBackup,
  inspectBackupPreview,
  parseAnyBackupText,
  restoreFullLibraryBackup,
  type BackupDuplicateStrategy,
  type BackupPreviewSummary,
  type FullLibraryBackupPayload,
} from '../storage/backupService';
import type { DocumentPageSetup } from '../storage/db';
import { workerExportDocument, type DocumentExportFormat } from '../workers/workerClient';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  docTitle: string;
  pageSetup: DocumentPageSetup;
  getCurrentContent: () => JSONContent | null;
  onBackupRestored: () => Promise<void>;
}

const FORMAT_OPTIONS: Array<{
  format: DocumentExportFormat;
  label: string;
  ext: string;
}> = [
  { format: 'docx', label: 'Word Document', ext: '.docx' },
  { format: 'pdf', label: 'PDF Document', ext: '.pdf' },
  { format: 'md', label: 'Markdown', ext: '.md' },
  { format: 'txt', label: 'Plain Text', ext: '.txt' },
  { format: 'rtf', label: 'Rich Text', ext: '.rtf' },
  { format: 'html', label: 'Web Page', ext: '.html' },
];

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  onClose,
  docTitle,
  pageSetup,
  getCurrentContent,
  onBackupRestored,
}) => {
  const { enabled: shieldOn } = usePrivacyStore();
  const { vaultEnabled, unlocked, unlockedVaultIds } = useVaultStore();

  const [backupPassword, setBackupPassword] = useState('');
  const [importPassword, setImportPassword] = useState('');
  const [pendingArchiveText, setPendingArchiveText] = useState<string | null>(null);
  const [parsedPreview, setParsedPreview] = useState<{
    payload: FullLibraryBackupPayload;
    summary: BackupPreviewSummary;
  } | null>(null);
  const [strategy, setStrategy] = useState<BackupDuplicateStrategy>('merge');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const safeSlug =
    (docTitle || 'silo-book-note')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'document';

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadFormat = async (format: DocumentExportFormat) => {
    const content = getCurrentContent();
    if (!content) {
      setError('Unlock your notes or select a document first.');
      return;
    }
    setError(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const blob = await workerExportDocument(
        format,
        docTitle || 'Untitled Document',
        content,
        pageSetup,
      );
      triggerDownload(blob, `${safeSlug}.${format}`);
      setStatusMsg(`Downloaded ${safeSlug}.${format} to your device.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEncryptedBackup = async () => {
    setError(null);
    setStatusMsg(null);
    if (!backupPassword && !(vaultEnabled && unlocked)) {
      setError('Enter a password (min. 6 characters) to protect the Safe Backup file.');
      return;
    }
    if (backupPassword && backupPassword.length < 6) {
      setError('Backup password must be at least 6 characters.');
      return;
    }

    setBusy(true);
    try {
      const payload = await collectFullLibraryBackup({
        vaultEnabled,
        unlocked,
        unlockedVaultIds,
      });
      const archive = await exportEncryptedPrivdocBackup(payload, backupPassword || undefined);
      triggerDownload(
        new Blob([archive], { type: 'application/json' }),
        `silo-book-backup-${new Date().toISOString().slice(0, 10)}.privdoc`,
      );
      setBackupPassword('');
      setStatusMsg(
        `Saved ${payload.documents.length} note(s), ${payload.journalEntries.length} journal entries, ${payload.timeCapsules.length} capsule(s), and ${payload.attachments.length} attachment(s) into Safe Backup (.privdoc).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create Safe Backup');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePortableJson = async () => {
    setError(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const payload = await collectFullLibraryBackup({
        vaultEnabled,
        unlocked,
        unlockedVaultIds,
      });
      triggerDownload(
        new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
        `silo-book-library-${new Date().toISOString().slice(0, 10)}.json`,
      );
      setStatusMsg(`Exported full portable library JSON (${payload.documents.length} documents).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'JSON export failed');
    } finally {
      setBusy(false);
    }
  };

  const inspectArchiveText = async (archiveText: string, pass?: string) => {
    setBusy(true);
    setError(null);
    try {
      const payload = await parseAnyBackupText(archiveText, pass);
      const summary = await inspectBackupPreview(payload);
      setParsedPreview({ payload, summary });
      setPendingArchiveText(null);
      setImportPassword('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'PASSPHRASE_REQUIRED') {
        setPendingArchiveText(archiveText);
        setError('This Safe Backup is password-protected. Enter its password below.');
      } else {
        setError(msg || 'Could not read backup file.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setStatusMsg(null);
    setParsedPreview(null);
    const text = await file.text();
    await inspectArchiveText(text, importPassword || undefined);
    e.target.value = '';
  };

  const handleConfirmRestore = async () => {
    if (!parsedPreview) return;
    setBusy(true);
    setError(null);
    try {
      const report = await restoreFullLibraryBackup(parsedPreview.payload, {
        strategy,
        vaultEnabled,
        unlocked,
      });
      setParsedPreview(null);
      await onBackupRestored();
      setStatusMsg(
        `Restored ${report.documentsRestored} doc(s), ${report.foldersRestored} notebook(s), ${report.journalsRestored} journal(s), ${report.capsulesRestored} capsule(s), ${report.attachmentsRestored} attachment(s).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/65 p-4">
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto border border-neutral-900 dark:border-neutral-700 bg-[var(--silo-surface)] p-6">
        <div className="flex items-center justify-between border-b border-[var(--silo-border)] pb-3.5">
          <h2 className="text-base font-semibold text-[var(--silo-ink)]">
            Export Document &amp; Full Sanctuary Backup
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {(shieldOn || vaultEnabled) && (
          <div className="mt-4 flex items-start gap-2.5 border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-3 text-xs text-amber-950 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Individual document exports and JSON backups are readable on disk. Use Encrypted Safe
              Backup (.privdoc) for AES-256-GCM password protection.
            </span>
          </div>
        )}

        {/* Download Current Document */}
        <div className="mt-4">
          <h3 className="text-xs font-semibold text-[var(--silo-ink)]">Download Current Document</h3>
          <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-2">
            {FORMAT_OPTIONS.map((item) => (
              <button
                key={item.format}
                type="button"
                disabled={busy || (vaultEnabled && !unlocked)}
                onClick={() => void handleDownloadFormat(item.format)}
                className="flex items-center justify-between gap-2 border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2.5 text-left text-xs font-medium text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-45 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  {item.format === 'html' || item.format === 'md' ? (
                    <Code className="w-3.5 h-3.5 text-[var(--silo-accent)] shrink-0" />
                  ) : item.format === 'pdf' || item.format === 'docx' ? (
                    <Download className="w-3.5 h-3.5 text-[var(--silo-accent)] shrink-0" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                  )}
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="font-mono text-[10px] text-[var(--silo-muted)]">{item.ext}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Full Sanctuary Backup */}
        <div className="mt-5 border-t border-[var(--silo-border)] pt-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--silo-ink)]">
            <Lock className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span>Full Sanctuary Backup (Notes, Notebooks, Journal, Capsules, Tags, Attachments)</span>
          </div>
          <p className="mt-1 text-xs text-[var(--silo-muted)]">
            {vaultEnabled && unlocked
              ? 'Leave password blank to reuse your vault passphrase, or choose a separate archive password.'
              : 'Choose a password to encrypt your entire library into a portable .privdoc archive.'}
          </p>

          <div className="mt-3 flex flex-wrap gap-2">
            <input
              type="password"
              value={backupPassword}
              onChange={(e) => setBackupPassword(e.target.value)}
              placeholder={
                vaultEnabled && unlocked ? 'Optional backup password' : 'Backup password (min 6 chars)'
              }
              className="flex-1 min-w-[180px] border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-xs text-[var(--silo-ink)] focus:border-[var(--silo-accent)] focus:outline-none"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveEncryptedBackup()}
              className="bg-neutral-950 dark:bg-white px-3.5 py-2 text-xs font-semibold text-white dark:text-neutral-950 hover:opacity-90 disabled:opacity-45 whitespace-nowrap cursor-pointer"
            >
              Export .privdoc
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSavePortableJson()}
              className="inline-flex items-center gap-1.5 border border-[var(--silo-border)] px-3 py-2 text-xs font-medium text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 whitespace-nowrap cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5" />
              Export JSON
            </button>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".privdoc,.json,application/json"
              onChange={(e) => void handleSelectBackupFile(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 border border-[var(--silo-border)] px-3 py-1.5 text-xs font-medium text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Restore from .privdoc or .json...</span>
            </button>
          </div>

          {pendingArchiveText && (
            <div className="mt-3 flex gap-2">
              <input
                type="password"
                value={importPassword}
                onChange={(e) => setImportPassword(e.target.value)}
                placeholder="Enter backup password"
                className="flex-1 border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-xs text-[var(--silo-ink)]"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void inspectArchiveText(pendingArchiveText, importPassword)}
                className="silo-accent-bg px-3 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Inspect Archive
              </button>
            </div>
          )}

          {parsedPreview && (
            <div className="mt-4 border border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] p-3.5 text-xs space-y-2.5">
              <div className="font-semibold text-[var(--silo-ink)]">Backup Restore Preview</div>
              <div className="grid grid-cols-3 gap-2 font-mono text-[11px] text-[var(--silo-ink)]">
                <div>{parsedPreview.summary.documentsCount} Docs</div>
                <div>{parsedPreview.summary.foldersCount} Notebooks</div>
                <div>{parsedPreview.summary.journalCount} Journals</div>
                <div>{parsedPreview.summary.capsulesCount} Capsules</div>
                <div>{parsedPreview.summary.tagsCount} Tags</div>
                <div>{parsedPreview.summary.attachmentsCount} Files</div>
              </div>
              {parsedPreview.summary.duplicateDocumentIds > 0 && (
                <div className="text-[11px] text-amber-800 dark:text-amber-200">
                  {parsedPreview.summary.duplicateDocumentIds} note ID(s) already exist locally.
                </div>
              )}
              <div>
                <label className="block text-[11px] font-medium mb-1">Duplicate Handling</label>
                <select
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value as BackupDuplicateStrategy)}
                  className="w-full border border-[var(--silo-border)] bg-[var(--silo-surface)] px-2.5 py-1.5 text-[var(--silo-ink)]"
                >
                  <option value="merge">Merge (keep whichever copy is newer)</option>
                  <option value="skip">Skip existing items (preserve local copies)</option>
                  <option value="overwrite">Overwrite existing items with backup</option>
                </select>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setParsedPreview(null)}
                  className="border border-[var(--silo-border)] bg-[var(--silo-surface)] px-3 py-1.5 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmRestore()}
                  className="silo-accent-bg px-4 py-1.5 font-semibold text-white cursor-pointer"
                >
                  Restore Library
                </button>
              </div>
            </div>
          )}
        </div>

        {statusMsg && (
          <p className="mt-4 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            {statusMsg}
          </p>
        )}
        {error && <p className="mt-4 text-xs text-rose-600 dark:text-rose-400">{error}</p>}
      </div>
    </div>
  );
};
