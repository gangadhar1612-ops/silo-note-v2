import React, { useState } from 'react';
import { Check, Copy, KeyRound, Lock, ShieldCheck, Unlock, X } from 'lucide-react';
import { useVaultStore } from '../state/useStores';
import { saveFolderCrashSafe, type FolderRecord } from '../storage/db';
import {
  workerInitNamedVault,
  workerLockNamedVault,
  workerUnlockNamedVault,
} from '../workers/workerClient';

interface PrivateVaultModalProps {
  open: boolean;
  targetFolder: FolderRecord | null;
  onClose: () => void;
  onVaultChanged: (vaultId: string) => Promise<void>;
}

export const PrivateVaultModal: React.FC<PrivateVaultModalProps> = ({
  open,
  targetFolder,
  onClose,
  onVaultChanged,
}) => {
  const { unlockedVaultIds, unlockPrivateVault, lockPrivateVault } = useVaultStore();

  const [vaultName, setVaultName] = useState('Private Sanctuary Vault');
  const [passphrase, setPassphrase] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [autoLockMinutes, setAutoLockMinutes] = useState(5);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [createdVaultId, setCreatedVaultId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const isCreating = !targetFolder;
  const isUnlocked = targetFolder ? unlockedVaultIds.includes(targetFolder.id) : false;

  const handleCreateVault = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (passphrase.length < 8) {
      setError('Use at least 8 characters for a Private Vault passphrase.');
      return;
    }
    if (passphrase !== confirmPass) {
      setError('Passphrases do not match.');
      return;
    }
    setBusy(true);
    try {
      const vaultId = crypto.randomUUID();
      const { header, recoveryKey: rec } = await workerInitNamedVault(vaultId, passphrase);
      const now = Date.now();
      await saveFolderCrashSafe({
        id: vaultId,
        name: vaultName.trim() || 'Private Vault',
        parentId: null,
        color: '#0F766E',
        pinned: true,
        isVault: true,
        vaultHeader: header,
        autoLockMinutes,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        localVersion: 1,
        serverVersion: 0,
        syncStatus: 'local-only',
      });
      unlockPrivateVault(vaultId);
      setCreatedVaultId(vaultId);
      setRecoveryKey(rec);
      setPassphrase('');
      setConfirmPass('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create Private Vault.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetFolder?.vaultHeader) return;
    setError(null);
    setBusy(true);
    try {
      await workerUnlockNamedVault(targetFolder.id, passphrase, targetFolder.vaultHeader);
      unlockPrivateVault(targetFolder.id);
      setPassphrase('');
      await onVaultChanged(targetFolder.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect Private Vault passphrase.');
    } finally {
      setBusy(false);
    }
  };

  const handleLockVault = async () => {
    if (!targetFolder) return;
    await workerLockNamedVault(targetFolder.id);
    lockPrivateVault(targetFolder.id);
    await onVaultChanged(targetFolder.id);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/65 p-4">
      <div className="w-full max-w-md border border-neutral-900 dark:border-neutral-700 bg-[var(--silo-surface)] p-6 text-xs">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--silo-border)] pb-3">
          <div className="flex items-center gap-2">
            <Lock className="w-5 h-5 text-[var(--silo-accent)]" />
            <div>
              <h2 className="text-base font-bold text-[var(--silo-ink)]">
                {recoveryKey
                  ? 'Save Vault Recovery Key'
                  : isCreating
                    ? 'New Private Vault Notebook'
                    : targetFolder.name}
              </h2>
              <p className="text-[11px] text-[var(--silo-muted)]">
                Protected by its own independent AES-256-GCM encryption key.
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

        {recoveryKey ? (
          <div className="mt-4 space-y-4">
            <p className="text-[var(--silo-ink)] leading-relaxed">
              Write down this one-time <strong>Recovery Key</strong> for your Private Vault. If you
              forget its passphrase, notes inside this vault cannot be decrypted without it.
            </p>
            <div className="border border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] p-3 font-mono text-xs font-bold tracking-wider break-all select-all">
              {recoveryKey}
            </div>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(recoveryKey);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 2000);
                }}
                className="inline-flex items-center gap-1.5 border border-[var(--silo-border)] px-3 py-2 font-medium cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy Key'}</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (createdVaultId) await onVaultChanged(createdVaultId);
                  setRecoveryKey(null);
                  onClose();
                }}
                className="silo-accent-bg px-4 py-2 font-semibold text-white cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : isCreating ? (
          <form onSubmit={(e) => void handleCreateVault(e)} className="mt-4 space-y-3">
            <div>
              <label className="block font-medium mb-1">Vault Notebook Name</label>
              <input
                type="text"
                required
                value={vaultName}
                onChange={(e) => setVaultName(e.target.value)}
                className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-[var(--silo-ink)] focus:border-[var(--silo-accent)] focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Vault Passphrase (min 8 chars)</label>
              <input
                type="password"
                required
                minLength={8}
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-[var(--silo-ink)] focus:border-[var(--silo-accent)] focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Confirm Passphrase</label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPass}
                onChange={(e) => setConfirmPass(e.target.value)}
                className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-[var(--silo-ink)] focus:border-[var(--silo-accent)] focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Auto-Lock Timeout</label>
              <select
                value={autoLockMinutes}
                onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
                className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-[var(--silo-ink)]"
              >
                <option value={2}>2 minutes</option>
                <option value={5}>5 minutes</option>
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes</option>
              </select>
            </div>
            {error && <div className="text-rose-600">{error}</div>}
            <button
              type="submit"
              disabled={busy}
              className="w-full silo-accent-bg py-2.5 font-semibold text-white cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Deriving Argon2id Key...' : 'Create Encrypted Vault'}
            </button>
          </form>
        ) : isUnlocked ? (
          <div className="mt-4 space-y-4">
            <div className="flex items-center gap-2 border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-emerald-800 dark:text-emerald-200">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>This Private Vault is currently unlocked in memory.</span>
            </div>
            <button
              type="button"
              onClick={() => void handleLockVault()}
              className="w-full inline-flex items-center justify-center gap-2 bg-neutral-950 dark:bg-white py-2.5 font-semibold text-white dark:text-neutral-950 cursor-pointer"
            >
              <Lock className="w-4 h-4" />
              <span>Lock Private Vault Now</span>
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleUnlockVault(e)} className="mt-4 space-y-3">
            <div>
              <label className="block font-medium mb-1">Enter Vault Passphrase</label>
              <input
                type="password"
                required
                autoFocus
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Private Vault passphrase..."
                className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-[var(--silo-ink)] focus:border-[var(--silo-accent)] focus:outline-none"
              />
            </div>
            {error && <div className="text-rose-600">{error}</div>}
            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 silo-accent-bg py-2.5 font-semibold text-white cursor-pointer disabled:opacity-50"
            >
              <Unlock className="w-4 h-4" />
              <span>{busy ? 'Unlocking...' : 'Unlock Vault'}</span>
            </button>
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--silo-muted)] pt-1">
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>Zero plaintext stored while locked.</span>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
