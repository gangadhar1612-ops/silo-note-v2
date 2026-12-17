import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, Check, Copy, X } from 'lucide-react';
import { resolveConflict } from '../services/syncService';
import { db, type ConflictRecord } from '../storage/db';
import { extractPlainTextFromJSON } from '../storage/persistence';

interface ConflictModalProps {
  open: boolean;
  onClose: () => void;
}

export const ConflictModal: React.FC<ConflictModalProps> = ({ open, onClose }) => {
  const conflicts = useLiveQuery(
    () => db.conflicts.filter((c) => !c.resolved).toArray(),
    [],
    [] as ConflictRecord[],
  );
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  if (!open) return null;

  const active = conflicts[0] ?? null;

  const handleResolve = async (id: string, choice: 'local' | 'remote' | 'both') => {
    setResolvingId(id);
    try {
      await resolveConflict(id, choice);
      if (conflicts.length <= 1) {
        onClose();
      }
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/65 p-4">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col border border-neutral-900 dark:border-neutral-700 bg-[var(--silo-surface)]">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--silo-border)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <h2 className="text-base font-bold text-[var(--silo-ink)]">
              Sync Conflict Resolution ({conflicts.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[var(--silo-muted)] hover:text-[var(--silo-ink)] cursor-pointer"
            aria-label="Close conflict resolver"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!active ? (
          <div className="p-8 text-center text-xs text-[var(--silo-muted)]">
            All document conflicts have been resolved.
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
            <p className="text-[var(--silo-muted)]">
              This document was edited on another device while this device had offline changes.
              Choose which version to keep — nothing is overwritten silently.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="border border-[var(--silo-border)] p-4 flex flex-col">
                <div className="flex items-center justify-between border-b border-[var(--silo-border)] pb-2">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--silo-accent)]">
                      This Device (Local v{active.localVersion})
                    </div>
                    <div className="font-semibold text-sm text-[var(--silo-ink)] mt-0.5">
                      {active.localTitle || 'Untitled'}
                    </div>
                  </div>
                  <span className="font-mono text-[10px] text-[var(--silo-muted)]">
                    {new Date(active.localUpdatedAt).toLocaleString()}
                  </span>
                </div>
                <div className="mt-3 max-h-64 overflow-y-auto whitespace-pre-wrap text-[var(--silo-ink)] leading-relaxed">
                  {extractPlainTextFromJSON(active.localContent).slice(0, 3000) || '(Empty)'}
                </div>
              </div>

              <div className="border border-[var(--silo-border)] p-4 flex flex-col">
                <div className="flex items-center justify-between border-b border-[var(--silo-border)] pb-2">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-amber-600">
                      Cloud Version (Server v{active.remoteVersion})
                    </div>
                    <div className="font-semibold text-sm text-[var(--silo-ink)] mt-0.5">
                      {active.remoteTitle || 'Untitled'}
                    </div>
                  </div>
                  <span className="font-mono text-[10px] text-[var(--silo-muted)]">
                    {new Date(active.remoteUpdatedAt).toLocaleString()}
                  </span>
                </div>
                <div className="mt-3 max-h-64 overflow-y-auto whitespace-pre-wrap text-[var(--silo-ink)] leading-relaxed">
                  {extractPlainTextFromJSON(active.remoteContent).slice(0, 3000) || '(Empty)'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--silo-border)]">
              <button
                type="button"
                disabled={resolvingId === active.id}
                onClick={() => void handleResolve(active.id, 'remote')}
                className="border border-[var(--silo-border)] px-3.5 py-2 font-semibold text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                Use Cloud Version
              </button>
              <button
                type="button"
                disabled={resolvingId === active.id}
                onClick={() => void handleResolve(active.id, 'local')}
                className="border border-[var(--silo-border)] px-3.5 py-2 font-semibold text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5" />
                  Keep My Version
                </span>
              </button>
              <button
                type="button"
                disabled={resolvingId === active.id}
                onClick={() => void handleResolve(active.id, 'both')}
                className="silo-accent-bg px-4 py-2 font-semibold text-white cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Copy className="w-3.5 h-3.5" />
                  Keep Both Copies
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
