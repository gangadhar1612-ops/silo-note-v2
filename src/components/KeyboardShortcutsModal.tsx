import React from 'react';
import { Keyboard, X } from 'lucide-react';

interface KeyboardShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: Array<{ keys: string; label: string }> = [
  { keys: 'Alt + P / Ctrl + Shift + H', label: 'Turn Hide Screen On or Off' },
  { keys: 'Hold Alt / Option', label: 'Temporarily peek full sentence while hidden' },
  { keys: 'Ctrl / Cmd + B / I / U', label: 'Bold, Italic, Underline' },
  { keys: 'Tab / Shift + Tab', label: 'Increase or decrease paragraph / list indent' },
  { keys: 'Ctrl / Cmd + F', label: 'Find in document' },
  { keys: 'Ctrl / Cmd + H', label: 'Find and Replace' },
  { keys: 'Ctrl / Cmd + S', label: 'Save right away' },
  { keys: 'Ctrl / Cmd + Z / Y', label: 'Undo / Redo' },
];

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  open,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/65 p-4">
      <div className="w-full max-w-lg border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] p-6">
        <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 pb-3">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
            <h2 className="text-base font-semibold text-neutral-950 dark:text-white">
              Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            aria-label="Close shortcuts"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-4 divide-y divide-neutral-200 dark:divide-neutral-800 text-xs max-h-[60vh] overflow-y-auto">
          {SHORTCUTS.map((item) => (
            <div key={item.keys} className="flex items-center justify-between gap-4 py-2.5">
              <span className="text-neutral-700 dark:text-neutral-300">{item.label}</span>
              <kbd className="border border-neutral-300 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-neutral-900 dark:text-neutral-100 whitespace-nowrap">
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="bg-neutral-950 dark:bg-white px-4 py-2 text-xs font-semibold text-white dark:text-neutral-950 hover:opacity-90 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
