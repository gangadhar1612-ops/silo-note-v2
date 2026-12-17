import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Check,
  Cloud,
  Database,
  Download,
  Lock,
  Palette,
  Settings,
  Shield,
  Smartphone,
  Trash2,
  Type,
} from 'lucide-react';
import { DOC_TEMPLATES } from '../editor/core/templates';
import { deleteAllCloudAccountData } from '../services/authService';
import { syncAllNow } from '../services/syncService';
import { useSyncStore, useVaultStore, useWorkspaceStore } from '../state/useStores';
import {
  db,
  savePreferences,
  type CustomTemplateRecord,
  type FolderRecord,
  type ThemeMode,
} from '../storage/db';
import { deleteCustomTemplate } from '../storage/tags';

interface SettingsViewProps {
  onOpenVault: () => void;
  onOpenExport: () => void;
  onOpenAuthSync: () => void;
  onResetWorkspaceAfterClear?: () => Promise<void>;
}

const ACCENT_SWATCHES = [
  { name: 'Indigo', hex: '#3730A3' },
  { name: 'Teal', hex: '#0F766E' },
  { name: 'Amber', hex: '#B45309' },
  { name: 'Crimson', hex: '#BE123C' },
  { name: 'Forest', hex: '#15803D' },
  { name: 'Slate', hex: '#334155' },
];

type SettingsTab = 'general' | 'editor' | 'privacy' | 'sync' | 'data';

export const SettingsView: React.FC<SettingsViewProps> = ({
  onOpenVault,
  onOpenExport,
  onOpenAuthSync,
  onResetWorkspaceAfterClear,
}) => {
  const {
    themeMode,
    accentColor,
    preferences,
    sidebarOpen,
    setThemeMode,
    setAccentColor,
    setPreferences,
    setSidebarOpen,
    setActiveView,
  } = useWorkspaceStore();
  const { vaultEnabled, unlocked, autoLockMinutes, lockOnBackground, setAutoLockMinutes, setLockOnBackground } =
    useVaultStore();
  const { authUser, lastSyncedAt } = useSyncStore();

  const folders = useLiveQuery(
    () => db.folders.filter((f) => !f.deletedAt).toArray(),
    [],
    [] as FolderRecord[],
  );
  const customTemplates = useLiveQuery(() => db.templates.toArray(), [], [] as CustomTemplateRecord[]);

  const [tab, setTab] = useState<SettingsTab>('general');
  const [storageSummary, setStorageSummary] = useState('Checking local storage...');
  const [cloudDeleteConfirm, setCloudDeleteConfirm] = useState('');
  const [localClearConfirm, setLocalClearConfirm] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (navigator.storage?.estimate) {
      void navigator.storage.estimate().then((est) => {
        const usedMb = ((est.usage ?? 0) / (1024 * 1024)).toFixed(2);
        const quotaMb = ((est.quota ?? 0) / (1024 * 1024)).toFixed(0);
        setStorageSummary(`${usedMb} MB used of ${quotaMb} MB available browser storage`);
      });
    } else {
      setStorageSummary('IndexedDB offline storage active');
    }
  }, []);

  const updatePref = async (patch: Partial<typeof preferences>) => {
    const saved = await savePreferences(patch);
    setPreferences(saved);
    if (patch.themeMode) setThemeMode(patch.themeMode);
    if (patch.accentColor) setAccentColor(patch.accentColor);
    setStatusMsg('Settings saved locally.');
    window.setTimeout(() => setStatusMsg(null), 2000);
  };

  const handleDeleteCloudData = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await deleteAllCloudAccountData(cloudDeleteConfirm.trim());
      setCloudDeleteConfirm('');
      setStatusMsg('All encrypted cloud records for your account have been permanently deleted.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Cloud deletion failed.');
    }
  };

  const handleClearLocalData = async () => {
    await db.transaction(
      'rw',
      [
        db.documents,
        db.folders,
        db.snapshots,
        db.tags,
        db.journalEntries,
        db.timeCapsules,
        db.attachments,
        db.writingActivity,
        db.syncQueue,
        db.tombstones,
        db.conflicts,
      ],
      async () => {
        await db.documents.clear();
        await db.folders.clear();
        await db.snapshots.clear();
        await db.tags.clear();
        await db.journalEntries.clear();
        await db.timeCapsules.clear();
        await db.attachments.clear();
        await db.writingActivity.clear();
        await db.syncQueue.clear();
        await db.tombstones.clear();
        await db.conflicts.clear();
      },
    );
    setLocalClearConfirm(false);
    setStatusMsg('Local documents cleared.');
    if (onResetWorkspaceAfterClear) {
      await onResetWorkspaceAfterClear();
    }
  };

  return (
    <main className="flex-1 overflow-y-auto bg-[var(--silo-canvas)] px-4 sm:px-8 py-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between border-b border-[var(--silo-border)] pb-4">
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-[var(--silo-accent)]" />
            <div>
              <h1 className="text-lg font-bold tracking-tight text-[var(--silo-ink)]">Settings</h1>
              <p className="text-xs text-[var(--silo-muted)]">
                Customize your sanctuary appearance, editor comfort, privacy locks, and data portability.
              </p>
            </div>
          </div>
          {statusMsg && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <Check className="w-3.5 h-3.5" />
              {statusMsg}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-[var(--silo-border)] pb-3 text-xs">
          {(
            [
              { id: 'general', label: 'Appearance & General', icon: Palette },
              { id: 'editor', label: 'Writing Editor', icon: Type },
              { id: 'privacy', label: 'Privacy & Security', icon: Shield },
              { id: 'sync', label: 'Sync & Devices', icon: Cloud },
              { id: 'data', label: 'Data & Storage', icon: Database },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 border px-3 py-1.5 cursor-pointer ${
                  tab === t.id
                    ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] font-semibold text-[var(--silo-ink)]'
                    : 'border-[var(--silo-border)] text-[var(--silo-muted)] hover:text-[var(--silo-ink)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {tab === 'general' && (
          <section className="space-y-5 border border-[var(--silo-border)] bg-[var(--silo-surface)] p-5 text-xs">
            <div>
              <h2 className="text-sm font-semibold text-[var(--silo-ink)]">Theme Mode</h2>
              <div className="mt-2 grid grid-cols-2 sm:grid-cols-5 gap-2">
                {(['light', 'dark', 'system', 'reading', 'focus'] as ThemeMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => void updatePref({ themeMode: m })}
                    className={`border py-2 px-3 capitalize cursor-pointer ${
                      themeMode === m
                        ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] font-semibold text-[var(--silo-ink)]'
                        : 'border-[var(--silo-border)] text-[var(--silo-muted)]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h2 className="text-sm font-semibold text-[var(--silo-ink)]">Custom Accent Color</h2>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {ACCENT_SWATCHES.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    onClick={() => void updatePref({ accentColor: sw.hex })}
                    className={`inline-flex items-center gap-1.5 border px-2.5 py-1.5 cursor-pointer ${
                      accentColor === sw.hex
                        ? 'border-[var(--silo-ink)] font-semibold'
                        : 'border-[var(--silo-border)]'
                    }`}
                  >
                    <span className="h-3 w-3 shrink-0" style={{ backgroundColor: sw.hex }} />
                    <span>{sw.name}</span>
                  </button>
                ))}
                <input
                  type="color"
                  value={accentColor}
                  onChange={(e) => void updatePref({ accentColor: e.target.value })}
                  aria-label="Pick custom accent color"
                  className="h-8 w-10 border border-[var(--silo-border)] bg-transparent cursor-pointer"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block font-medium mb-1">Date Format</label>
                <select
                  value={preferences.dateFormat}
                  onChange={(e) =>
                    void updatePref({ dateFormat: e.target.value as typeof preferences.dateFormat })
                  }
                  className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-2.5 py-2 text-[var(--silo-ink)]"
                >
                  <option value="MMM D, YYYY">Jan 15, 2026</option>
                  <option value="YYYY-MM-DD">2026-01-15</option>
                  <option value="DD/MM/YYYY">15/01/2026</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Time Format</label>
                <select
                  value={preferences.timeFormat}
                  onChange={(e) =>
                    void updatePref({ timeFormat: e.target.value as typeof preferences.timeFormat })
                  }
                  className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-2.5 py-2 text-[var(--silo-ink)]"
                >
                  <option value="12h">12-hour (AM/PM)</option>
                  <option value="24h">24-hour</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Default Notebook</label>
                <select
                  value={preferences.defaultNotebookId ?? ''}
                  onChange={(e) => void updatePref({ defaultNotebookId: e.target.value || null })}
                  className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-2.5 py-2 text-[var(--silo-ink)]"
                >
                  <option value="">All Notes (Root)</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex items-center justify-between border border-[var(--silo-border)] p-3 cursor-pointer">
              <div>
                <div className="font-semibold text-[var(--silo-ink)]">Show Sidebar Navigation</div>
                <div className="text-[11px] text-[var(--silo-muted)]">
                  Toggle the left notebook and document tree visibility.
                </div>
              </div>
              <input
                type="checkbox"
                checked={sidebarOpen}
                onChange={(e) => setSidebarOpen(e.target.checked)}
                className="h-4 w-4"
              />
            </label>
          </section>
        )}

        {tab === 'editor' && (
          <section className="space-y-5 border border-[var(--silo-border)] bg-[var(--silo-surface)] p-5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium mb-1">Default Font Family</label>
                <select
                  value={preferences.editorFont}
                  onChange={(e) =>
                    void updatePref({ editorFont: e.target.value as typeof preferences.editorFont })
                  }
                  className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-2.5 py-2 text-[var(--silo-ink)]"
                >
                  <option value="sans">Modern Sans (Inter / System)</option>
                  <option value="serif">Literary Serif (Georgia / Cambria)</option>
                  <option value="mono">Monospace (JetBrains Mono)</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Default Font Size ({preferences.editorFontSize}px)</label>
                <input
                  type="range"
                  min={13}
                  max={22}
                  value={preferences.editorFontSize}
                  onChange={(e) => void updatePref({ editorFontSize: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Line Spacing</label>
                <select
                  value={preferences.editorLineHeight}
                  onChange={(e) => void updatePref({ editorLineHeight: e.target.value })}
                  className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-2.5 py-2 text-[var(--silo-ink)]"
                >
                  <option value="1.4">Compact (1.4)</option>
                  <option value="1.6">Balanced (1.6)</option>
                  <option value="1.8">Spacious (1.8)</option>
                  <option value="2.0">Editorial (2.0)</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Default Paper Width</label>
                <select
                  value={preferences.editorWidth}
                  onChange={(e) => void updatePref({ editorWidth: Number(e.target.value) })}
                  className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-2.5 py-2 text-[var(--silo-ink)]"
                >
                  <option value={640}>Focused Column (640px)</option>
                  <option value={760}>Standard Page (760px)</option>
                  <option value={900}>Wide Canvas (900px)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-medium mb-1">Default New Document Template</label>
              <select
                value={preferences.defaultTemplateId}
                onChange={(e) => void updatePref({ defaultTemplateId: e.target.value })}
                className="w-full sm:w-72 border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-2.5 py-2 text-[var(--silo-ink)]"
              >
                {DOC_TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            {customTemplates.length > 0 && (
              <div className="border-t border-[var(--silo-border)] pt-4">
                <h3 className="font-semibold text-[var(--silo-ink)] mb-2">Custom Templates</h3>
                <div className="space-y-1.5">
                  {customTemplates.map((ct) => (
                    <div
                      key={ct.id}
                      className="flex items-center justify-between border border-[var(--silo-border)] px-3 py-2"
                    >
                      <span className="font-medium">{ct.label}</span>
                      <button
                        type="button"
                        onClick={() => void deleteCustomTemplate(ct.id)}
                        className="text-rose-600 hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {tab === 'privacy' && (
          <section className="space-y-4 border border-[var(--silo-border)] bg-[var(--silo-surface)] p-5 text-xs">
            <div className="flex items-center justify-between border border-[var(--silo-border)] p-4">
              <div>
                <div className="flex items-center gap-1.5 font-semibold text-sm text-[var(--silo-ink)]">
                  <Lock className="w-4 h-4 text-[var(--silo-accent)]" />
                  <span>App Passphrase Vault</span>
                </div>
                <p className="mt-1 text-[var(--silo-muted)]">
                  {vaultEnabled
                    ? unlocked
                      ? 'Encrypted locally with Argon2id + AES-256-GCM (Currently Unlocked).'
                      : 'Encrypted locally (Currently Locked).'
                    : 'Not enabled yet. Set a passphrase to encrypt local notes and enable Cloud Sync.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenVault}
                className="silo-accent-bg px-3.5 py-2 font-semibold text-white cursor-pointer"
              >
                {vaultEnabled ? 'Manage Vault' : 'Enable Vault'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium mb-1">Auto-Lock Inactivity Timeout</label>
                <select
                  value={autoLockMinutes}
                  onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
                  className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-2.5 py-2 text-[var(--silo-ink)]"
                >
                  <option value={0}>Disabled</option>
                  <option value={2}>After 2 minutes</option>
                  <option value={5}>After 5 minutes</option>
                  <option value={15}>After 15 minutes</option>
                  <option value={30}>After 30 minutes</option>
                </select>
              </div>

              <label className="flex items-center justify-between border border-[var(--silo-border)] p-3 cursor-pointer">
                <div>
                  <div className="font-semibold text-[var(--silo-ink)]">Lock on Tab Hidden</div>
                  <div className="text-[11px] text-[var(--silo-muted)]">
                    Lock Private Vaults when switching away from this browser tab.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={lockOnBackground}
                  onChange={(e) => setLockOnBackground(e.target.checked)}
                  className="h-4 w-4"
                />
              </label>
            </div>
          </section>
        )}

        {tab === 'sync' && (
          <section className="space-y-4 border border-[var(--silo-border)] bg-[var(--silo-surface)] p-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border border-[var(--silo-border)] p-4">
              <div>
                <div className="font-semibold text-sm text-[var(--silo-ink)]">
                  {authUser ? `Signed in as ${authUser.email}` : 'Guest / Offline-Only Mode'}
                </div>
                <div className="text-[var(--silo-muted)] mt-0.5">
                  {lastSyncedAt
                    ? `Last encrypted sync: ${new Date(lastSyncedAt).toLocaleString()}`
                    : 'All notes reside exclusively in browser IndexedDB on this device.'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {authUser && (
                  <button
                    type="button"
                    onClick={() => void syncAllNow()}
                    className="border border-[var(--silo-border)] px-3 py-2 font-medium cursor-pointer"
                  >
                    Sync Now
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenAuthSync}
                  className="silo-accent-bg px-3.5 py-2 font-semibold text-white cursor-pointer"
                >
                  {authUser ? 'Account & Selective Sync' : 'Connect Cloud Sync'}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveView('devices')}
              className="w-full flex items-center justify-between border border-[var(--silo-border)] p-4 hover:border-[var(--silo-accent)] cursor-pointer text-left"
            >
              <div className="flex items-center gap-2.5">
                <Smartphone className="w-4 h-4 text-[var(--silo-accent)]" />
                <div>
                  <div className="font-semibold text-[var(--silo-ink)]">
                    Linked Devices &amp; QR Device Pairing
                  </div>
                  <div className="text-[11px] text-[var(--silo-muted)]">
                    Pair another browser using a 6-digit verified ECDH session or revoke lost devices.
                  </div>
                </div>
              </div>
              <span className="font-semibold text-[var(--silo-accent)]">Manage →</span>
            </button>
          </section>
        )}

        {tab === 'data' && (
          <section className="space-y-4 border border-[var(--silo-border)] bg-[var(--silo-surface)] p-5 text-xs">
            <div className="border border-[var(--silo-border)] p-4">
              <div className="font-semibold text-sm text-[var(--silo-ink)]">Local Browser Storage</div>
              <p className="mt-1 font-mono text-[11px] text-[var(--silo-muted)]">{storageSummary}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onOpenExport}
                  className="inline-flex items-center gap-1.5 silo-accent-bg px-4 py-2 font-semibold text-white cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Full Library Backup &amp; Restore</span>
                </button>
              </div>
            </div>

            {authUser && (
              <div className="border border-rose-500/40 bg-rose-50/40 dark:bg-rose-950/20 p-4 space-y-2.5">
                <div className="flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="w-4 h-4" />
                  <span>Delete Encrypted Cloud Data</span>
                </div>
                <p className="text-[11px] text-[var(--silo-muted)]">
                  Permanently deletes all encrypted synced documents, notebooks, tags, journals, capsules,
                  and attachments stored on Supabase for your account. Local data stays intact. Type{' '}
                  <code className="font-mono font-bold">DELETE_MY_SILO_CLOUD_DATA</code> to confirm.
                </p>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={cloudDeleteConfirm}
                    onChange={(e) => setCloudDeleteConfirm(e.target.value)}
                    placeholder="DELETE_MY_SILO_CLOUD_DATA"
                    className="flex-1 min-w-[200px] border border-rose-400/50 bg-white dark:bg-neutral-900 px-3 py-1.5 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => void handleDeleteCloudData()}
                    className="bg-rose-700 px-3.5 py-1.5 font-semibold text-white cursor-pointer"
                  >
                    Erase Cloud Copy
                  </button>
                </div>
              </div>
            )}

            <div className="border border-[var(--silo-border)] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-[var(--silo-ink)]">Clear Local Workspace Data</div>
                  <div className="text-[11px] text-[var(--silo-muted)]">
                    Removes all local documents, journals, capsules, and attachments from this browser.
                  </div>
                </div>
                {!localClearConfirm && (
                  <button
                    type="button"
                    onClick={() => setLocalClearConfirm(true)}
                    className="inline-flex items-center gap-1 border border-rose-500/40 px-3 py-1.5 text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Local Data</span>
                  </button>
                )}
              </div>
              {localClearConfirm && (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleClearLocalData()}
                    className="bg-rose-700 px-3.5 py-1.5 font-semibold text-white cursor-pointer"
                  >
                    Yes, Erase All Local Notes
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocalClearConfirm(false)}
                    className="border border-[var(--silo-border)] px-3 py-1.5 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            {errorMsg && <p className="text-rose-600">{errorMsg}</p>}
          </section>
        )}
      </div>
    </main>
  );
};
