import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Laptop,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  sendPasswordResetEmail,
  signInWithEmail,
  signInWithGoogleOAuth,
  signOutAccount,
  signUpWithEmail,
} from '../services/authService';
import { getSupabaseConfig } from '../services/supabaseClient';
import { syncAllNow } from '../services/syncService';
import { useSyncStore, useVaultStore, useWorkspaceStore } from '../state/useStores';
import { db, savePreferences, type ConflictRecord, type FolderRecord } from '../storage/db';

interface AuthSyncModalProps {
  open: boolean;
  onClose: () => void;
  onOpenVaultSetup: () => void;
  onOpenConflicts: () => void;
  onOpenDevices: () => void;
}

export const AuthSyncModal: React.FC<AuthSyncModalProps> = ({
  open,
  onClose,
  onOpenVaultSetup,
  onOpenConflicts,
  onOpenDevices,
}) => {
  const { authUser, syncStatus, lastSyncedAt, lastSyncError, pendingCount, conflictCount, keyLocked, isOnline } =
    useSyncStore();
  const { vaultEnabled, unlocked } = useVaultStore();
  const { preferences, setPreferences } = useWorkspaceStore();

  const folders = useLiveQuery(
    () => db.folders.filter((f) => !f.deletedAt && !f.isVault).toArray(),
    [],
    [] as FolderRecord[],
  );
  const unresolvedConflicts = useLiveQuery(
    () => db.conflicts.filter((c) => !c.resolved).toArray(),
    [],
    [] as ConflictRecord[],
  );

  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const { configured } = getSupabaseConfig();
  const selectiveIds = preferences.selectiveSyncFolderIds;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
        setNotice('Signed in. Zero-knowledge sync ready.');
        await syncAllNow();
      } else if (mode === 'signup') {
        const res = await signUpWithEmail(email, password);
        if (res.needsConfirmation) {
          setNotice('Check your email to confirm your account, then sign in.');
        } else {
          setNotice('Account created. Set an encryption passphrase before syncing.');
        }
      } else {
        await sendPasswordResetEmail(email);
        setNotice('Password reset link sent to your email.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const toggleSelectiveFolder = async (folderId: string) => {
    const allIds = folders.map((f) => f.id);
    const current = selectiveIds ?? allIds;
    const next = current.includes(folderId)
      ? current.filter((id) => id !== folderId)
      : [...current, folderId];
    const normalized = next.length === allIds.length ? null : next;
    const updated = await savePreferences({ selectiveSyncFolderIds: normalized });
    setPreferences(updated);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/65 p-4">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto border border-neutral-900 dark:border-neutral-700 bg-[var(--silo-surface)] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--silo-border)] pb-3">
          <div className="flex items-center gap-2.5">
            <Cloud className="w-5 h-5 text-[var(--silo-accent)]" />
            <div>
              <h2 className="text-base font-bold text-[var(--silo-ink)]">
                Account &amp; Encrypted Sync
              </h2>
              <p className="text-xs text-[var(--silo-muted)]">
                End-to-end encrypted before leaving your device.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[var(--silo-muted)] hover:text-[var(--silo-ink)] cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!configured && (
          <div className="mt-4 border border-amber-400/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs text-amber-950 dark:text-amber-200">
            <div className="font-semibold">Guest / Local Mode Active</div>
            <p className="mt-1 opacity-90 leading-relaxed">
              Cloud credentials (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) are not configured in
              this environment. Your entire library works 100% offline on this device.
            </p>
          </div>
        )}

        {authUser ? (
          <div className="mt-4 space-y-4 text-xs">
            <div className="border border-[var(--silo-border)] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--silo-muted)]">
                    Signed in
                  </div>
                  <div className="font-semibold text-sm text-[var(--silo-ink)]">{authUser.email}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void signOutAccount()}
                  className="inline-flex items-center gap-1.5 border border-[var(--silo-border)] px-2.5 py-1 text-xs font-medium text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-[var(--silo-muted)] font-mono">
                <span>Status: {syncStatus}</span>
                <span>·</span>
                <span>Pending: {pendingCount}</span>
                {lastSyncedAt && (
                  <>
                    <span>·</span>
                    <span>Last sync: {new Date(lastSyncedAt).toLocaleTimeString()}</span>
                  </>
                )}
              </div>
              {lastSyncError && (
                <div className="text-rose-600 dark:text-rose-400">{lastSyncError}</div>
              )}
            </div>

            {(!vaultEnabled || !unlocked || keyLocked) && (
              <div className="border border-amber-500/60 bg-amber-50 dark:bg-amber-950/30 p-3 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2">
                  <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-amber-950 dark:text-amber-200">
                      Encryption Passphrase Required to Sync
                    </div>
                    <p className="text-[11px] text-amber-900 dark:text-amber-300 mt-0.5">
                      SILO-BOOK never uploads unencrypted notes. Set up or unlock your Vault first.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenVaultSetup();
                  }}
                  className="silo-accent-bg px-3 py-1.5 text-xs font-semibold text-white shrink-0 cursor-pointer"
                >
                  {vaultEnabled ? 'Unlock' : 'Set Up Lock'}
                </button>
              </div>
            )}

            {(conflictCount > 0 || unresolvedConflicts.length > 0) && (
              <div className="border border-amber-500 bg-amber-50 dark:bg-amber-950/40 p-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-amber-950 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    {unresolvedConflicts.length || conflictCount} document conflict(s) need your
                    choice.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenConflicts();
                  }}
                  className="bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  Resolve
                </button>
              </div>
            )}

            {folders.length > 0 && (
              <div className="border border-[var(--silo-border)] p-3 space-y-2">
                <div className="font-semibold text-[var(--silo-ink)]">
                  Selective Notebook Sync
                </div>
                <p className="text-[11px] text-[var(--silo-muted)]">
                  Choose which notebooks synchronize to your encrypted cloud account.
                </p>
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  {folders.map((f) => {
                    const checked = selectiveIds === null || selectiveIds.includes(f.id);
                    return (
                      <label
                        key={f.id}
                        className="flex items-center gap-2 border border-[var(--silo-border)] px-2 py-1.5 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => void toggleSelectiveFolder(f.id)}
                          className="accent-[var(--silo-accent)]"
                        />
                        <span className="truncate">{f.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDevices();
                }}
                className="inline-flex items-center gap-1.5 border border-[var(--silo-border)] px-3 py-2 font-medium text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <Laptop className="w-3.5 h-3.5" />
                <span>Manage &amp; Pair Devices</span>
              </button>

              <button
                type="button"
                disabled={!isOnline || !vaultEnabled || !unlocked || syncStatus === 'syncing'}
                onClick={() => void syncAllNow(true)}
                className="inline-flex items-center gap-1.5 silo-accent-bg px-4 py-2 font-semibold text-white disabled:opacity-45 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                <span>Sync Now</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4 text-xs">
            <div className="flex items-center border border-[var(--silo-border)] p-0.5 bg-neutral-100 dark:bg-neutral-900">
              {(
                [
                  { id: 'signin', label: 'Sign In' },
                  { id: 'signup', label: 'Create Account' },
                  { id: 'reset', label: 'Reset Password' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setMode(t.id);
                    setError(null);
                    setNotice(null);
                  }}
                  className={`flex-1 py-1.5 font-medium cursor-pointer ${
                    mode === t.id
                      ? 'bg-[var(--silo-surface)] text-[var(--silo-ink)] font-semibold'
                      : 'text-[var(--silo-muted)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
              <div>
                <label className="block font-medium text-[var(--silo-ink)] mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-xs text-[var(--silo-ink)] focus:border-[var(--silo-accent)] focus:outline-none"
                />
              </div>

              {mode !== 'reset' && (
                <div>
                  <label className="block font-medium text-[var(--silo-ink)] mb-1">Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Account password"
                    className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-xs text-[var(--silo-ink)] focus:border-[var(--silo-accent)] focus:outline-none"
                  />
                </div>
              )}

              {error && (
                <div className="border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 p-2.5 text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}
              {notice && (
                <div className="border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 p-2.5 text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{notice}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy || !configured}
                className="w-full silo-accent-bg py-2.5 font-semibold text-white disabled:opacity-45 cursor-pointer"
              >
                {busy
                  ? 'Working...'
                  : mode === 'signin'
                    ? 'Sign In'
                    : mode === 'signup'
                      ? 'Create Account'
                      : 'Send Reset Email'}
              </button>
            </form>

            {configured && (
              <button
                type="button"
                onClick={() => void signInWithGoogleOAuth()}
                className="w-full border border-[var(--silo-border)] bg-[var(--silo-surface)] py-2 font-semibold text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                Continue with Google
              </button>
            )}

            <div className="pt-2 border-t border-[var(--silo-border)] flex items-start gap-2 text-[11px] text-[var(--silo-muted)]">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                You can always use SILO-BOOK without an account. Signing in only syncs encrypted
                envelopes protected by your separate Vault passphrase.
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
