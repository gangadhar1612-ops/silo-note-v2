import React from 'react';
import { EyeOff, Lock, ShieldAlert, X } from 'lucide-react';

interface SecurityModelModalProps {
  open: boolean;
  onClose: () => void;
}

export const SecurityModelModal: React.FC<SecurityModelModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/65 p-4">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 pb-4">
          <div>
            <h2 className="text-lg font-semibold text-neutral-950 dark:text-white">Privacy Guide</h2>
            <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
              How Hide Screen and Lock App with Password protect your writing.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            aria-label="Close privacy guide"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
          <div className="border border-neutral-300 dark:border-neutral-700 p-4">
            <div className="flex items-center gap-2 font-semibold text-neutral-950 dark:text-white">
              <EyeOff className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
              <span>1. Hide Screen — Scrambles text from people nearby</span>
            </div>
            <p className="mt-2 text-neutral-600 dark:text-neutral-400">
              While you type in cafés, trains, or classrooms, Hide Screen replaces surrounding
              letters with scrambled symbols, dots, or soft blur. Only the active word around your
              cursor stays clear, so you can edit smoothly without turning protection off.
            </p>
          </div>

          <div className="border border-neutral-300 dark:border-neutral-700 p-4">
            <div className="flex items-center gap-2 font-semibold text-neutral-950 dark:text-white">
              <Lock className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>2. Lock App with Password — Protects saved notes on this device</span>
            </div>
            <p className="mt-2 text-neutral-600 dark:text-neutral-400">
              Your notes stay 100% on this device — never sent to any server or cloud account. When
              you turn on Lock App with Password, your notes are locked so nobody opening this
              browser later can read them without your password or Recovery Key.
            </p>
          </div>

          <div className="border border-neutral-300 dark:border-neutral-700 p-4">
            <div className="flex items-center gap-2 font-semibold text-neutral-950 dark:text-white">
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>3. Good to Know</span>
            </div>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-neutral-600 dark:text-neutral-400">
              <li>
                No website can stop device screenshots, screen recording software, or someone taking
                a photo with a phone camera.
              </li>
              <li>
                Lock your notes and lock your computer or phone screen whenever you walk away.
              </li>
              <li>
                Downloaded Word, PDF, Markdown, and Text files are saved readable on your device.
                Use Safe Backup (.privdoc) for password-protected copies.
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="bg-neutral-950 dark:bg-white px-4 py-2 text-sm font-semibold text-white dark:text-neutral-950 hover:opacity-90 transition-opacity cursor-pointer"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
