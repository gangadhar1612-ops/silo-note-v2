import React, { useEffect, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import { Clock, History, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { extractPlainTextFromJSON } from '../storage/persistence';
import {
  deleteSnapshot,
  listDocumentSnapshots,
  type DecryptedSnapshot,
} from '../storage/snapshots';

interface VersionHistoryModalProps {
  open: boolean;
  docId: string | null;
  unlocked: boolean;
  onClose: () => void;
  onCreateManualSnapshot: () => Promise<void>;
  onRestoreSnapshot: (snapshot: DecryptedSnapshot) => Promise<void>;
}

export const VersionHistoryModal: React.FC<VersionHistoryModalProps> = ({
  open,
  docId,
  unlocked,
  onClose,
  onCreateManualSnapshot,
  onRestoreSnapshot,
}) => {
  const [snapshots, setSnapshots] = useState<DecryptedSnapshot[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadList = async () => {
    if (!docId) return;
    setLoading(true);
    try {
      const list = await listDocumentSnapshots(docId, unlocked);
      setSnapshots(list);
      setSelectedId((prev) => (prev && list.some((s) => s.id === prev) ? prev : list[0]?.id ?? null));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && docId) {
      void loadList();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, docId, unlocked]);

  if (!open) return null;

  const selected = snapshots.find((s) => s.id === selectedId) ?? null;
  const previewText = selected
    ? extractPlainTextFromJSON(selected.content as JSONContent).slice(0, 2000)
    : '';

  const formatTimestamp = (ts: number) =>
    new Date(ts).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/65 p-4">
      <div className="w-full max-w-3xl max-h-[86vh] flex flex-col border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111]">
        <div className="flex items-center justify-between gap-3 border-b border-neutral-200 dark:border-neutral-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
            <h2 className="text-base font-semibold text-neutral-950 dark:text-white">
              Version History
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await onCreateManualSnapshot();
                await loadList();
              }}
              className="inline-flex items-center gap-1.5 bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Save Snapshot
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
              aria-label="Close version history"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          {/* Snapshot List */}
          <div className="md:col-span-5 border-b md:border-b-0 md:border-r border-neutral-200 dark:border-neutral-800 overflow-y-auto p-3 space-y-1.5 max-h-60 md:max-h-none">
            {loading ? (
              <p className="py-6 text-center text-xs text-neutral-500">Loading saved versions...</p>
            ) : snapshots.length === 0 ? (
              <div className="py-8 px-3 text-center text-xs text-neutral-500 dark:text-neutral-400">
                No snapshots yet. Click <strong>Save Snapshot</strong> or keep editing — automatic
                copies are saved every 15 minutes.
              </div>
            ) : (
              snapshots.map((snap) => {
                const isActive = snap.id === selected?.id;
                return (
                  <div
                    key={snap.id}
                    className={`group flex items-start justify-between gap-2 border p-2.5 text-xs transition-colors ${
                      isActive
                        ? 'border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/40'
                        : 'border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-900'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(snap.id)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-neutral-950 dark:text-white">
                        <Clock className="w-3 h-3 text-neutral-400 shrink-0" />
                        <span className="truncate">{formatTimestamp(snap.createdAt)}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400 font-mono tabular-nums">
                        <span>{snap.wordCount} words</span>
                        <span>·</span>
                        <span>{snap.isManual ? 'Manual' : 'Auto'}</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteSnapshot(snap.id);
                        await loadList();
                      }}
                      className="p-1 text-neutral-400 hover:text-rose-600 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                      aria-label="Delete snapshot"
                      title="Delete snapshot"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Snapshot Preview */}
          <div className="md:col-span-7 flex flex-col min-h-0 overflow-hidden bg-neutral-50 dark:bg-neutral-950">
            {selected ? (
              <>
                <div className="flex items-center justify-between gap-3 border-b border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-neutral-950 dark:text-white truncate">
                      {selected.title || 'Untitled Note'}
                    </div>
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Saved {formatTimestamp(selected.createdAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await onRestoreSnapshot(selected);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 bg-neutral-950 dark:bg-white px-3 py-1.5 text-xs font-semibold text-white dark:text-neutral-950 hover:opacity-90 shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restore This Version
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-4 text-sm leading-relaxed text-neutral-800 dark:text-neutral-200 whitespace-pre-wrap">
                  {previewText || '(Empty document)'}
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center p-6 text-xs text-neutral-500">
                Select a saved version to preview its text.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
