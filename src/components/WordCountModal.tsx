import React from 'react';
import { X } from 'lucide-react';
import type { DocumentCounts } from '../state/useStores';

interface WordCountModalProps {
  open: boolean;
  counts: DocumentCounts;
  onClose: () => void;
}

export const WordCountModal: React.FC<WordCountModalProps> = ({ open, counts, onClose }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/65 p-4">
      <div className="w-full max-w-sm border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] p-6">
        <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 pb-3">
          <h2 className="text-base font-semibold text-neutral-950 dark:text-white">Word Count</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            aria-label="Close word count"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <dl className="mt-4 divide-y divide-neutral-200 dark:divide-neutral-800 text-sm">
          <div className="flex items-center justify-between py-2.5">
            <dt className="text-neutral-600 dark:text-neutral-400">Words</dt>
            <dd className="font-mono font-semibold tabular-nums text-neutral-950 dark:text-white">
              {counts.words.toLocaleString()}
            </dd>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <dt className="text-neutral-600 dark:text-neutral-400">Characters</dt>
            <dd className="font-mono font-semibold tabular-nums text-neutral-950 dark:text-white">
              {counts.characters.toLocaleString()}
            </dd>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <dt className="text-neutral-600 dark:text-neutral-400">Characters (no spaces)</dt>
            <dd className="font-mono font-semibold tabular-nums text-neutral-950 dark:text-white">
              {counts.charsNoSpaces.toLocaleString()}
            </dd>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <dt className="text-neutral-600 dark:text-neutral-400">Reading time</dt>
            <dd className="font-mono font-semibold tabular-nums text-neutral-950 dark:text-white">
              ~{counts.readingMinutes} min
            </dd>
          </div>
        </dl>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="bg-neutral-950 dark:bg-white px-4 py-2 text-xs font-semibold text-white dark:text-neutral-950 hover:opacity-90 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
