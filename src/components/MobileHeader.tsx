import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  Cloud,
  Download,
  Eye,
  EyeOff,
  FileText,
  History,
  Home,
  Hourglass,
  Lock,
  LockOpen,
  Menu,
  Moon,
  MoreVertical,
  Network,
  Redo2,
  Search,
  Settings,
  Settings2,
  Shield,
  ShieldCheck,
  Sun,
  Undo2,
} from 'lucide-react';
import { usePrivacyStore, useSyncStore, useVaultStore, useWorkspaceStore } from '../state/useStores';

interface MobileHeaderProps {
  editor: Editor | null;
  docTitle: string;
  onTitleChange: (title: string) => void;
  onToggleShield: () => void;
  onOpenVault: () => void;
  onLockNow: () => void;
  onOpenExport: () => void;
  onOpenVersionHistory: () => void;
  onOpenPageSetup: () => void;
  onOpenWordCount: () => void;
  onOpenSecurityModel: () => void;
  onOpenAuthSync?: () => void;
}

export const MobileHeader: React.FC<MobileHeaderProps> = ({
  editor,
  docTitle,
  onTitleChange,
  onToggleShield,
  onOpenVault,
  onLockNow,
  onOpenExport,
  onOpenVersionHistory,
  onOpenPageSetup,
  onOpenWordCount,
  onOpenSecurityModel,
  onOpenAuthSync,
}) => {
  const {
    enabled: shieldOn,
    peekSentence,
    setPeekSentence,
    autocorrectMode,
    setAutocorrectMode,
  } = usePrivacyStore();
  const { vaultEnabled, unlocked } = useVaultStore();
  const { authUser } = useSyncStore();
  const { activeView, setActiveView, darkMode, toggleDarkMode, toggleSidebar, setFindOpen } =
    useWorkspaceStore();

  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [moreOpen]);

  return (
    <header
      className={`md:hidden flex items-center justify-between gap-1.5 h-12 border-b px-2 bg-[var(--silo-surface)] shrink-0 ${
        shieldOn
          ? 'border-[var(--silo-accent)]'
          : 'border-[var(--silo-border)]'
      }`}
    >
      {/* Files / Outline Drawer Button */}
      <button
        type="button"
        onClick={toggleSidebar}
        className="flex items-center justify-center min-w-[44px] min-h-[44px] text-[var(--silo-ink)] active:bg-neutral-100 dark:active:bg-neutral-800 cursor-pointer"
        aria-label="Open documents"
      >
        <Menu className="w-5 h-5" />
      </button>

      {/* Truncated Editable Document Title or View Label */}
      {activeView === 'editor' ? (
        <input
          type="text"
          value={docTitle}
          onChange={(e) => onTitleChange(e.target.value)}
          disabled={vaultEnabled && !unlocked}
          aria-label="Document title"
          placeholder="Untitled"
          className="min-w-0 flex-1 border border-transparent bg-transparent px-1.5 py-1 text-sm font-semibold text-[var(--silo-ink)] focus:border-[var(--silo-accent)] focus:outline-none truncate"
        />
      ) : (
        <span className="min-w-0 flex-1 px-1.5 text-sm font-bold tracking-tight text-[var(--silo-ink)] capitalize truncate">
          {activeView}
        </span>
      )}

      {/* Quick Undo / Redo */}
      {activeView === 'editor' && (
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => editor?.chain().focus().undo().run()}
            disabled={!editor?.can().undo()}
            className="flex items-center justify-center min-w-[40px] min-h-[40px] text-[var(--silo-ink)] disabled:opacity-35 cursor-pointer"
            aria-label="Undo"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().redo().run()}
            disabled={!editor?.can().redo()}
            className="flex items-center justify-center min-w-[40px] min-h-[40px] text-[var(--silo-ink)] disabled:opacity-35 cursor-pointer"
            aria-label="Redo"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Hold to Peek when Hide Screen is ON */}
      {shieldOn && (
        <button
          type="button"
          onTouchStart={(e) => {
            e.preventDefault();
            setPeekSentence(true);
          }}
          onTouchEnd={() => setPeekSentence(false)}
          onTouchCancel={() => setPeekSentence(false)}
          onMouseDown={() => setPeekSentence(true)}
          onMouseUp={() => setPeekSentence(false)}
          onMouseLeave={() => setPeekSentence(false)}
          className={`flex items-center justify-center min-w-[40px] min-h-[40px] border px-2 text-xs font-medium select-none cursor-pointer ${
            peekSentence
              ? 'silo-accent-bg border-[var(--silo-accent)] text-white'
              : 'border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 text-[var(--silo-ink)]'
          }`}
          aria-label="Hold to peek active sentence"
          title="Hold to Peek"
        >
          <Eye className="w-4 h-4" />
        </button>
      )}

      {/* Prominent Hide Screen Toggle */}
      <button
        type="button"
        onClick={onToggleShield}
        aria-pressed={shieldOn}
        className={`inline-flex items-center gap-1 min-h-[40px] px-2.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
          shieldOn
            ? 'silo-accent-bg text-white'
            : 'border border-neutral-900 dark:border-neutral-200 bg-neutral-950 dark:bg-white text-white dark:text-neutral-950'
        }`}
      >
        {shieldOn ? <Shield className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
        <span>{shieldOn ? 'Hidden' : 'Hide'}</span>
      </button>

      {/* Overflow Menu */}
      <div ref={moreRef} className="relative shrink-0">
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          className="flex items-center justify-center min-w-[44px] min-h-[44px] text-[var(--silo-ink)] cursor-pointer"
          aria-label="More document options"
          aria-expanded={moreOpen}
        >
          <MoreVertical className="w-5 h-5" />
        </button>

        {moreOpen && (
          <div className="absolute right-0 top-full z-50 mt-1 w-64 max-h-[80vh] overflow-y-auto border border-neutral-900 dark:border-neutral-700 bg-[var(--silo-surface)] py-1.5 text-sm shadow-md">
            <div className="px-3.5 py-1 text-[10px] font-mono uppercase tracking-wider text-[var(--silo-muted)]">
              Sanctuary Views
            </div>
            {(
              [
                { id: 'home', label: 'Home', icon: Home },
                { id: 'editor', label: 'Notebooks & Editor', icon: BookOpen },
                { id: 'journal', label: 'Daily Journal', icon: CalendarDays },
                { id: 'capsules', label: 'Time Capsules', icon: Hourglass },
                { id: 'graph', label: 'Knowledge Graph', icon: Network },
                { id: 'stats', label: 'Writing Statistics', icon: BarChart3 },
                { id: 'settings', label: 'Settings', icon: Settings },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setActiveView(item.id);
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  <Icon className="w-4 h-4 text-[var(--silo-accent)]" />
                  <span>{item.label}</span>
                </button>
              );
            })}

            <div className="my-1 border-t border-[var(--silo-border)]" />

            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                onOpenExport();
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <Download className="w-4 h-4 text-[var(--silo-accent)]" />
              <span>Export / Backup</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                setActiveView('editor');
                setFindOpen(true, true);
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <Search className="w-4 h-4 text-neutral-500" />
              <span>Find &amp; Replace</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                onOpenVersionHistory();
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <History className="w-4 h-4 text-neutral-500" />
              <span>Version History</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                onOpenPageSetup();
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <Settings2 className="w-4 h-4 text-neutral-500" />
              <span>Page Setup</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                onOpenWordCount();
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <FileText className="w-4 h-4 text-neutral-500" />
              <span>Word Count</span>
            </button>

            <div className="my-1 border-t border-[var(--silo-border)]" />

            <button
              type="button"
              onClick={() => {
                const order = ['auto', 'underline', 'off'] as const;
                const next = order[(order.indexOf(autocorrectMode) + 1) % order.length];
                setAutocorrectMode(next);
              }}
              className="w-full flex items-center justify-between px-3.5 py-2 text-left text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <span>Auto-Fix Spelling</span>
              <span className="text-xs font-mono uppercase text-[var(--silo-accent)]">
                {autocorrectMode}
              </span>
            </button>

            {onOpenAuthSync && (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenAuthSync();
                }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <Cloud className="w-4 h-4 text-neutral-500" />
                <span>{authUser ? 'Account & Sync' : 'Connect Cloud Sync'}</span>
              </button>
            )}

            {vaultEnabled && unlocked ? (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onLockNow();
                }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <LockOpen className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>Lock Notes Now</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenVault();
                }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <Lock className="w-4 h-4 text-neutral-500" />
                <span>{vaultEnabled ? 'Unlock Notes' : 'Lock App with Password'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                toggleDarkMode();
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              {darkMode ? <Sun className="w-4 h-4 text-neutral-500" /> : <Moon className="w-4 h-4 text-neutral-500" />}
              <span>{darkMode ? 'Light Theme' : 'Dark Theme'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                onOpenSecurityModel();
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[var(--silo-accent)] hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Privacy Guide</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
