import React from 'react';
import { X } from 'lucide-react';
import type { DocumentPageSetup, PageBackground, PageMargins } from '../storage/db';

interface PageSetupModalProps {
  open: boolean;
  value: DocumentPageSetup;
  onChange: (next: DocumentPageSetup) => void;
  onClose: () => void;
}

const BACKGROUNDS: Array<{ id: PageBackground; label: string; swatch: string }> = [
  { id: 'white', label: 'Clean White', swatch: 'bg-white border-neutral-300' },
  { id: 'warm', label: 'Warm Paper', swatch: 'bg-[#FBF7EE] border-amber-300' },
  { id: 'dark', label: 'Soft Dark', swatch: 'bg-[#141414] border-neutral-700' },
];

const MARGINS: Array<{ id: PageMargins; label: string; desc: string }> = [
  { id: 'narrow', label: 'Narrow', desc: 'More words per line' },
  { id: 'normal', label: 'Normal', desc: 'Balanced classic width' },
  { id: 'wide', label: 'Wide', desc: 'Extra breathing room' },
];

export const PageSetupModal: React.FC<PageSetupModalProps> = ({
  open,
  value,
  onChange,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/65 p-4">
      <div className="w-full max-w-md border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] p-6">
        <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 pb-3">
          <h2 className="text-base font-semibold text-neutral-950 dark:text-white">Page Setup</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            aria-label="Close page setup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-4 space-y-5 text-xs">
          <div>
            <div className="font-semibold text-neutral-900 dark:text-neutral-100">
              Page Background
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {BACKGROUNDS.map((bg) => {
                const selected = value.background === bg.id;
                return (
                  <button
                    key={bg.id}
                    type="button"
                    onClick={() => onChange({ ...value, background: bg.id })}
                    className={`flex flex-col items-center gap-2 border p-3 transition-colors cursor-pointer ${
                      selected
                        ? 'border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/40 font-semibold'
                        : 'border-neutral-300 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-900'
                    }`}
                  >
                    <span className={`h-7 w-10 border ${bg.swatch}`} />
                    <span className="text-neutral-900 dark:text-neutral-100">{bg.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="font-semibold text-neutral-900 dark:text-neutral-100">Page Margins</div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {MARGINS.map((m) => {
                const selected = value.margins === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onChange({ ...value, margins: m.id })}
                    className={`border p-2.5 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/40'
                        : 'border-neutral-300 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-900'
                    }`}
                  >
                    <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                      {m.label}
                    </div>
                    <div className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                      {m.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="bg-neutral-950 dark:bg-white px-5 py-2 text-xs font-semibold text-white dark:text-neutral-950 hover:opacity-90 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
