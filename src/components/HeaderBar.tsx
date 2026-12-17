import React, { useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  CloudOff,
  Download,
  EyeOff,
  Lock,
  LockOpen,
  Menu,
  Moon,
  Palette,
  Plus,
  Search,
  Settings,
  Shield,
  Star,
  Sun,
  Timer,
  User,
} from 'lucide-react';
import { usePrivacyStore, useSyncStore, useVaultStore, useWorkspaceStore } from '../state/useStores';
import type { ThemeMode } from '../storage/db';
import { PWAInstallButton } from './PWAInstallButton';
import { useOnlineStatus } from './usePWAInstall';

interface HeaderBarProps {
  docTitle: string;
  docStarred: boolean;
  titleInputRef?: React.RefObject<HTMLInputElement | null>;
  onTitleChange: (title: string) => void;
  onToggleStar: () => void;
  onToggleShield: () => void;
  onOpenVault: () => void;
  onOpenExport: () => void;
  onLockNow: () => void;
  onNewDoc?: () => void;
  onOpenSearch?: () => void;
  onOpenAuthSync?: () => void;
  onOpenFocusTimer?: () => void;
}

const THEME_LABELS: Array<{ id: ThemeMode; label: string }> = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'System' },
  { id: 'reading', label: 'Reading' },
  { id: 'focus', label: 'Focus' },
];

export const HeaderBar: React.FC<HeaderBarProps> = ({
  docTitle,
  docStarred,
  titleInputRef,
  onTitleChange,
  onToggleStar,
  onToggleShield,
  onOpenVault,
  onOpenExport,
  onLockNow,
  onNewDoc,
  onOpenSearch,
  onOpenAuthSync,
  onOpenFocusTimer,
}) => {
  const { enabled: shieldOn } = usePrivacyStore();
  const { vaultEnabled, unlocked } = useVaultStore();
  const {
    activeView,
    setActiveView,
    saveState,
    saveError,
    themeMode,
    setThemeMode,
    darkMode,
    toggleSidebar,
    zenMode,
    setZenMode,
  } = useWorkspaceStore();
  const { authUser, syncStatus, pendingCount, conflictCount } = useSyncStore();
  const isOnline = useOnlineStatus();

  const [themeMenuOpen, setThemeMenuOpen] = useState(false);

  const syncLabel = (() => {
    if (saveState === 'saving') return 'Saving...';
    if (saveState === 'error') return saveError || 'Save failed';
    if (!authUser) return isOnline ? 'Saved on this device' : 'Saved locally (Offline)';
    if (!isOnline) return pendingCount > 0 ? `Offline · ${pendingCount} queued` : 'Offline';
    if (syncStatus === 'syncing') return 'Syncing...';
    if (syncStatus === 'conflict' || conflictCount > 0) return `${conflictCount} conflict(s)`;
    if (syncStatus === 'key-locked') return 'Sync paused (Unlock vault)';
    if (syncStatus === 'failed') return 'Sync retry queued';
    if (syncStatus === 'pending' || pendingCount > 0) return `Pending sync (${pendingCount})`;
    if (syncStatus === 'synced') return 'Synced';
    return 'Saved on this device';
  })();

  if (zenMode) {
    return (
      <header className="hidden md:flex items-center justify-between gap-4 border-b border-[var(--silo-border)] bg-[var(--silo-surface)] px-4 py-2">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-sm font-bold tracking-tight text-[var(--silo-ink)] whitespace-nowrap shrink-0">
            silo-book
          </span>
          <span className="text-xs text-[var(--silo-muted)]" aria-hidden="true">
            ·
          </span>
          <span className="text-xs text-[var(--silo-muted)] truncate max-w-[260px]">
            {docTitle || 'Untitled Document'}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onOpenFocusTimer && (
            <button
              type="button"
              onClick={onOpenFocusTimer}
              className="inline-flex items-center gap-1.5 border border-[var(--silo-border)] bg-[var(--silo-surface)] px-3 py-1.5 text-xs font-medium text-[var(--silo-ink)] hover:opacity-85 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Timer className="w-3.5 h-3.5" />
              <span>Focus Timer</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleShield}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              shieldOn
                ? 'silo-accent-bg text-white'
                : 'border border-[var(--silo-border)] bg-[var(--silo-surface)] text-[var(--silo-ink)] hover:opacity-85'
            }`}
            title="Scrambles text from people nearby (Alt + P)"
          >
            {shieldOn ? <Shield className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{shieldOn ? 'Hide Screen: On' : 'Hide Screen'}</span>
          </button>
          <button
            type="button"
            onClick={() => setZenMode(false)}
            className="border border-[var(--silo-border)] px-3 py-1.5 text-xs font-medium text-[var(--silo-ink)] hover:opacity-85 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Exit Focus
          </button>
        </div>
      </header>
    );
  }

  return (
    <header
      className={`hidden md:flex items-center justify-between gap-2.5 border-b px-4 py-2 transition-colors bg-[var(--silo-surface)] ${
        shieldOn
          ? 'border-[var(--silo-accent)]'
          : 'border-[var(--silo-border)]'
      }`}
    >
      {/* Left Zone: Sidebar toggle + Wordmark + Star + Document Title + Sync Status */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button
          type="button"
          onClick={toggleSidebar}
          className="border border-transparent hover:border-[var(--silo-border)] p-1.5 text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-900 transition-colors shrink-0 cursor-pointer"
          aria-label="Toggle sidebar"
          title="Sidebar"
        >
          <Menu className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => setActiveView('home')}
          className="text-base font-bold tracking-tight text-[var(--silo-ink)] whitespace-nowrap shrink-0 cursor-pointer hover:opacity-80"
        >
          silo-book
        </button>

        {activeView === 'editor' && (
          <>
            <span className="text-[var(--silo-border)]" aria-hidden="true">
              /
            </span>

            <button
              type="button"
              onClick={onToggleStar}
              disabled={vaultEnabled && !unlocked}
              className="p-1 text-neutral-400 hover:text-amber-500 transition-colors shrink-0 cursor-pointer"
              aria-label={docStarred ? 'Unstar document' : 'Star document'}
              title={docStarred ? 'Favorite' : 'Add to Favorites'}
            >
              <Star className={`w-4 h-4 ${docStarred ? 'fill-amber-400 text-amber-500' : ''}`} />
            </button>

            <input
              ref={titleInputRef}
              type="text"
              value={docTitle}
              onChange={(e) => onTitleChange(e.target.value)}
              disabled={vaultEnabled && !unlocked}
              aria-label="Document title"
              placeholder="Untitled Document"
              className="min-w-0 flex-1 max-w-xs lg:max-w-sm border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-[var(--silo-ink)] placeholder:text-neutral-400 hover:border-[var(--silo-border)] focus:border-[var(--silo-accent)] focus:outline-none truncate"
            />
          </>
        )}

        <div className="hidden xl:flex items-center gap-1.5 text-xs text-[var(--silo-muted)] whitespace-nowrap shrink-0 pl-1">
          {conflictCount > 0 ? (
            <button
              type="button"
              onClick={onOpenAuthSync}
              className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{syncLabel}</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1">
              {authUser ? (
                isOnline ? (
                  <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <CloudOff className="w-3.5 h-3.5" />
                )
              ) : null}
              <span>{syncLabel}</span>
            </span>
          )}
        </div>
      </div>

      {/* Right Zone */}
      <div className="flex items-center gap-1.5 shrink-0">
        {onOpenSearch && (
          <button
            type="button"
            onClick={onOpenSearch}
            className="border border-[var(--silo-border)] p-1.5 text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-900 shrink-0 cursor-pointer"
            title="Search notes (Ctrl+F)"
            aria-label="Search"
          >
            <Search className="w-4 h-4" />
          </button>
        )}

        {onNewDoc && (
          <button
            type="button"
            onClick={onNewDoc}
            disabled={vaultEnabled && !unlocked}
            className="inline-flex items-center gap-1 border border-[var(--silo-border)] bg-[var(--silo-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-900 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            title="New Document"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>
        )}

        <PWAInstallButton />

        {vaultEnabled ? (
          unlocked ? (
            <button
              type="button"
              onClick={onLockNow}
              className="inline-flex items-center gap-1.5 border border-[var(--silo-border)] bg-[var(--silo-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 whitespace-nowrap shrink-0 cursor-pointer"
              title="Lock your notes right now"
            >
              <LockOpen className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
              <span>Lock</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenVault}
              className="inline-flex items-center gap-1.5 border border-amber-500 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Unlock</span>
            </button>
          )
        ) : (
          <button
            type="button"
            onClick={onOpenVault}
            className="inline-flex items-center gap-1.5 border border-[var(--silo-border)] bg-[var(--silo-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 whitespace-nowrap shrink-0 cursor-pointer"
            title="Protect notes on this device"
          >
            <Lock className="w-3.5 h-3.5 text-[var(--silo-muted)]" />
            <span className="hidden lg:inline">Lock App</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenExport}
          className="inline-flex items-center gap-1.5 border border-[var(--silo-border)] bg-[var(--silo-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 whitespace-nowrap shrink-0 cursor-pointer"
          title="Download Word, PDF, Markdown, Text, or Save Safe Backup"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Export</span>
        </button>

        <button
          type="button"
          onClick={onToggleShield}
          aria-pressed={shieldOn}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            shieldOn
              ? 'silo-accent-bg text-white'
              : 'border border-neutral-900 dark:border-neutral-200 bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 hover:opacity-90'
          }`}
          title="Scrambles text from people nearby (Alt + P)"
        >
          {shieldOn ? <Shield className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          <span>{shieldOn ? 'Hide: On' : 'Hide Screen'}</span>
        </button>

        {/* Theme Dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setThemeMenuOpen((v) => !v)}
            className="border border-[var(--silo-border)] p-1.5 text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-900 shrink-0 cursor-pointer"
            aria-label="Switch theme"
            title={`Theme: ${themeMode}`}
          >
            {themeMode === 'reading' || themeMode === 'focus' ? (
              <Palette className="w-4 h-4" />
            ) : darkMode ? (
              <Sun className="w-4 h-4" />
            ) : (
              <Moon className="w-4 h-4" />
            )}
          </button>

          {themeMenuOpen && (
            <div className="absolute right-0 top-full z-40 mt-1 w-36 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] py-1 shadow-md">
              {THEME_LABELS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setThemeMode(t.id);
                    setThemeMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-1.5 text-xs cursor-pointer ${
                    themeMode === t.id
                      ? 'font-semibold text-[var(--silo-accent)] bg-neutral-50 dark:bg-neutral-900'
                      : 'text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                  }`}
                >
                  <span>{t.label}</span>
                  {themeMode === t.id && <span>•</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        {onOpenAuthSync && (
          <button
            type="button"
            onClick={onOpenAuthSync}
            className={`inline-flex items-center gap-1.5 border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              authUser
                ? 'border-emerald-600/40 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                : 'border-[var(--silo-border)] bg-[var(--silo-surface)] text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800'
            }`}
            title={authUser ? `Signed in as ${authUser.email}` : 'Cloud Sync & Account'}
          >
            <User className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{authUser ? 'Account' : 'Sync'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveView('settings')}
          className={`border p-1.5 shrink-0 cursor-pointer ${
            activeView === 'settings'
              ? 'border-[var(--silo-accent)] text-[var(--silo-accent)]'
              : 'border-[var(--silo-border)] text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-900'
          }`}
          aria-label="Settings"
          title="Settings"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
