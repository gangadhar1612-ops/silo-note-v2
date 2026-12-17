import React from 'react';
import { EyeOff, HardDrive, Lock, Shield, X } from 'lucide-react';

interface WelcomeTipsOverlayProps {
  open: boolean;
  onDismiss: () => void;
  onTryHideScreen: () => void;
}

export const WelcomeTipsOverlay: React.FC<WelcomeTipsOverlayProps> = ({
  open,
  onDismiss,
  onTryHideScreen,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/60 p-4">
      <div className="w-full max-w-2xl border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 pb-3.5">
          <div>
            <h2 className="text-lg font-semibold text-neutral-950 dark:text-white">
              Welcome to silo-book
            </h2>
            <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
              Your private offline notebook — no accounts, no internet needed.
            </p>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="p-1.5 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            aria-label="Close welcome tips"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="border border-neutral-300 dark:border-neutral-700 p-3.5 bg-neutral-50/70 dark:bg-neutral-900/50">
            <div className="flex items-center gap-2 font-semibold text-neutral-950 dark:text-white">
              <EyeOff className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0" />
              <span>1. Hide Screen</span>
            </div>
            <p className="mt-2 leading-relaxed text-neutral-600 dark:text-neutral-400">
              Scrambles text from people nearby while keeping the word at your cursor clear. Press{' '}
              <span className="font-mono font-semibold text-neutral-800 dark:text-neutral-200">
                Alt + P
              </span>{' '}
              or hold{' '}
              <span className="font-mono font-semibold text-neutral-800 dark:text-neutral-200">
                Alt
              </span>{' '}
              to peek a full sentence.
            </p>
          </div>

          <div className="border border-neutral-300 dark:border-neutral-700 p-3.5 bg-neutral-50/70 dark:bg-neutral-900/50">
            <div className="flex items-center gap-2 font-semibold text-neutral-950 dark:text-white">
              <Lock className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span>2. Lock App with Password</span>
            </div>
            <p className="mt-2 leading-relaxed text-neutral-600 dark:text-neutral-400">
              Protects saved notes on this device so nobody opening this browser can read them
              without your password.
            </p>
          </div>

          <div className="border border-neutral-300 dark:border-neutral-700 p-3.5 bg-neutral-50/70 dark:bg-neutral-900/50">
            <div className="flex items-center gap-2 font-semibold text-neutral-950 dark:text-white">
              <HardDrive className="w-4 h-4 text-neutral-700 dark:text-neutral-300 shrink-0" />
              <span>3. Saved on Your Device</span>
            </div>
            <p className="mt-2 leading-relaxed text-neutral-600 dark:text-neutral-400">
              Everything stays offline on your computer or phone. Download Word, PDF, Markdown, or
              Save Safe Backup files anytime.
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={() => {
              onTryHideScreen();
              onDismiss();
            }}
            className="inline-flex items-center gap-1.5 border border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 px-4 py-2 text-xs font-semibold text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5" />
            Try Hide Screen
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="bg-neutral-950 dark:bg-white px-5 py-2 text-xs font-semibold text-white dark:text-neutral-950 hover:opacity-90 cursor-pointer"
          >
            Start Writing
          </button>
        </div>
      </div>
    </div>
  );
};
