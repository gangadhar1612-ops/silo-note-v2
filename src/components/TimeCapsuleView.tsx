import React, { useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  CheckCircle2,
  Hourglass,
  Info,
  Lock,
  LockOpen,
  Plus,
  Trash2,
} from 'lucide-react';
import { sha256Hex } from '../crypto/e2eeCore';
import { useSyncStore, useVaultStore } from '../state/useStores';
import { db, enqueueSyncOperation, type TimeCapsuleRecord } from '../storage/db';
import { extractPlainTextFromJSON } from '../storage/persistence';
import { workerDecryptEnvelope, workerEncryptEnvelope } from '../workers/workerClient';

const CAPSULE_CATEGORIES = ['Future Self', 'Memories', 'Goals & Promises', 'Milestone', 'Gratitude'];

export const TimeCapsuleView: React.FC = () => {
  const { authUser } = useSyncStore();
  const { vaultEnabled, unlocked } = useVaultStore();

  const capsules = useLiveQuery(
    () => db.timeCapsules.filter((c) => !c.deletedAt).toArray(),
    [],
    [] as TimeCapsuleRecord[],
  );

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Future Self');
  const [bodyText, setBodyText] = useState('');
  const [openDateStr, setOpenDateStr] = useState(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    return d.toISOString().slice(0, 10);
  });

  const [openedPreview, setOpenedPreview] = useState<{
    capsule: TimeCapsuleRecord;
    text: string;
    digestVerified: boolean;
  } | null>(null);
  const [earlyConfirmId, setEarlyConfirmId] = useState<string | null>(null);
  const [earlyConfirmPhrase, setEarlyConfirmPhrase] = useState('');
  const [error, setError] = useState<string | null>(null);

  const sortedCapsules = useMemo(
    () => [...capsules].sort((a, b) => a.openAt - b.openAt),
    [capsules],
  );

  const applyPresetMonths = (months: number) => {
    const d = new Date();
    d.setMonth(d.getMonth() + months);
    setOpenDateStr(d.toISOString().slice(0, 10));
  };

  const buildContent = (raw: string): JSONContent => ({
    type: 'doc',
    content: raw
      .split('\n')
      .map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })),
  });

  const handleSaveCapsule = async (sealImmediately: boolean) => {
    setError(null);
    const cleanTitle = title.trim();
    const cleanBody = bodyText.trim();
    if (!cleanTitle || !cleanBody) {
      setError('Give your Time Capsule a title and message first.');
      return;
    }
    const openAt = new Date(`${openDateStr}T09:00:00`).getTime();
    if (sealImmediately && openAt <= Date.now()) {
      setError('Choose a future opening date to seal this Time Capsule.');
      return;
    }
    if (vaultEnabled && !unlocked) {
      setError('Unlock your app vault first to seal an encrypted capsule.');
      return;
    }

    const id = crypto.randomUUID();
    const now = Date.now();
    const content = buildContent(cleanBody);
    const canonical = JSON.stringify(content);
    const sealedDigest = sealImmediately ? await sha256Hex(canonical) : undefined;
    const queue = Boolean(authUser);

    let iv: string | undefined;
    let ciphertext: string | undefined;
    if (vaultEnabled) {
      const enc = await workerEncryptEnvelope(`capsule:${id}`, content);
      iv = enc.iv;
      ciphertext = enc.ciphertext;
    }

    const record: TimeCapsuleRecord = {
      id,
      title: cleanTitle,
      category,
      state: sealImmediately ? 'sealed' : 'draft',
      openAt,
      sealedAt: sealImmediately ? now : null,
      openedAt: null,
      createdAt: now,
      updatedAt: now,
      encrypted: vaultEnabled,
      iv,
      ciphertext,
      plainContent: vaultEnabled ? undefined : content,
      sealedDigest,
      deletedAt: null,
      localVersion: 1,
      serverVersion: 0,
      syncStatus: queue ? 'pending' : 'local-only',
      ownerUserId: authUser?.id ?? null,
    };

    await db.timeCapsules.put(record);
    if (queue) {
      await enqueueSyncOperation('capsule', id, 'upsert');
    }

    setTitle('');
    setBodyText('');
  };

  const handleOpenCapsule = async (cap: TimeCapsuleRecord, isEarlyBreak = false) => {
    setError(null);
    if (cap.encrypted && !unlocked) {
      setError('Unlock your Vault first to decrypt this Time Capsule.');
      return;
    }

    let content: JSONContent;
    if (cap.encrypted && cap.iv && cap.ciphertext) {
      content = await workerDecryptEnvelope<JSONContent>(`capsule:${cap.id}`, cap.iv, cap.ciphertext);
    } else {
      content = cap.plainContent ?? { type: 'doc', content: [{ type: 'paragraph' }] };
    }

    const digestNow = await sha256Hex(JSON.stringify(content));
    const digestVerified = !cap.sealedDigest || cap.sealedDigest === digestNow;
    const now = Date.now();
    const queue = Boolean(authUser);

    const updated: TimeCapsuleRecord = {
      ...cap,
      state: 'opened',
      openedAt: cap.openedAt ?? now,
      updatedAt: now,
      localVersion: (cap.localVersion ?? 0) + 1,
      syncStatus: queue ? 'pending' : cap.syncStatus,
    };
    await db.timeCapsules.put(updated);
    if (queue) {
      await enqueueSyncOperation('capsule', cap.id, 'upsert');
    }

    setEarlyConfirmId(null);
    setEarlyConfirmPhrase('');
    setOpenedPreview({
      capsule: updated,
      text: extractPlainTextFromJSON(content),
      digestVerified,
    });
    void isEarlyBreak;
  };

  const handleSealDraft = async (cap: TimeCapsuleRecord) => {
    if (cap.openAt <= Date.now()) {
      setError('Draft opening date must be in the future before sealing.');
      return;
    }
    let content = cap.plainContent;
    if (cap.encrypted && cap.iv && cap.ciphertext) {
      content = await workerDecryptEnvelope<JSONContent>(`capsule:${cap.id}`, cap.iv, cap.ciphertext);
    }
    if (!content) return;
    const sealedDigest = await sha256Hex(JSON.stringify(content));
    const queue = Boolean(authUser);
    await db.timeCapsules.put({
      ...cap,
      state: 'sealed',
      sealedAt: Date.now(),
      sealedDigest,
      updatedAt: Date.now(),
      localVersion: (cap.localVersion ?? 0) + 1,
      syncStatus: queue ? 'pending' : cap.syncStatus,
    });
    if (queue) await enqueueSyncOperation('capsule', cap.id, 'upsert');
  };

  const handleDeleteCapsule = async (id: string) => {
    const existing = await db.timeCapsules.get(id);
    if (!existing) return;
    const now = Date.now();
    const queue = Boolean(authUser);
    await db.timeCapsules.put({
      ...existing,
      deletedAt: now,
      updatedAt: now,
      localVersion: (existing.localVersion ?? 0) + 1,
      syncStatus: queue ? 'pending' : existing.syncStatus,
    });
    await db.tombstones.put({
      id: `capsule:${id}`,
      entityType: 'capsule',
      entityId: id,
      deletedAt: now,
      ownerUserId: existing.ownerUserId ?? authUser?.id ?? null,
    });
    if (queue) await enqueueSyncOperation('capsule', id, 'delete');
    if (openedPreview?.capsule.id === id) setOpenedPreview(null);
  };

  const formatCountdown = (openAt: number) => {
    const diff = openAt - Date.now();
    if (diff <= 0) return 'Ready to open';
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    if (days > 0) return `${days}d ${hours}h remaining`;
    return `${Math.max(1, hours)}h remaining`;
  };

  return (
    <main className="flex-1 overflow-y-auto bg-[var(--silo-bg)] p-6 md:p-10">
      <div className="mx-auto max-w-4xl space-y-6 text-xs">
        <header className="border-b border-[var(--silo-border)] pb-4">
          <div className="flex items-center gap-2 text-[var(--silo-accent)] font-mono text-[11px] uppercase tracking-wider">
            <Hourglass className="w-3.5 h-3.5" />
            <span>SILO TIME CAPSULE</span>
          </div>
          <h1 className="mt-1 text-xl font-bold tracking-tight text-[var(--silo-ink)]">
            Letters to Your Future Self
          </h1>
          <p className="mt-1 text-[var(--silo-muted)]">
            Seal memories, goals, and private reflections until a chosen future date.
          </p>
        </header>

        {/* Honest Security Disclosure */}
        <div className="flex items-start gap-2.5 border border-[var(--silo-border)] bg-[var(--silo-surface)] p-3.5 text-[11px] text-[var(--silo-muted)]">
          <Info className="w-4 h-4 text-[var(--silo-accent)] shrink-0 mt-0.5" />
          <span>
            <strong>How Capsule Locks Work:</strong> Capsules are encrypted with your local AES-256-GCM
            key (when Vault Lock is enabled) and protected with a SHA-256 content integrity digest.
            The opening countdown is enforced by this app and your device clock rather than a
            trusted third-party time-lock server.
          </span>
        </div>

        {error && (
          <div className="border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 p-3 text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Opened Capsule Reader */}
        {openedPreview && (
          <section className="border border-[var(--silo-accent)] bg-[var(--silo-surface)] p-5 space-y-3">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--silo-border)] pb-3">
              <div>
                <div className="text-[11px] font-mono uppercase text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    Opened · {openedPreview.digestVerified ? 'Original Sealed Integrity Verified' : 'Modified Since Seal'}
                  </span>
                </div>
                <h2 className="mt-1 text-base font-bold text-[var(--silo-ink)]">
                  {openedPreview.capsule.title}
                </h2>
                <div className="text-[11px] text-[var(--silo-muted)] font-mono">
                  Sealed {openedPreview.capsule.sealedAt ? new Date(openedPreview.capsule.sealedAt).toLocaleDateString() : '—'} · Category: {openedPreview.capsule.category}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpenedPreview(null)}
                className="border border-[var(--silo-border)] px-2.5 py-1 text-xs cursor-pointer"
              >
                Close Reader
              </button>
            </div>
            <div className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--silo-ink)]">
              {openedPreview.text}
            </div>
          </section>
        )}

        {/* Create New Capsule */}
        <section className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-5 space-y-4">
          <h2 className="font-bold text-sm text-[var(--silo-ink)]">Create a Time Capsule</h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block font-medium mb-1">Capsule Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Note for my 30th birthday"
                className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-[var(--silo-ink)] focus:border-[var(--silo-accent)] focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-[var(--silo-ink)]"
              >
                {CAPSULE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block font-medium mb-1">Opening Date</label>
              <input
                type="date"
                value={openDateStr}
                onChange={(e) => setOpenDateStr(e.target.value)}
                className="border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-1.5 font-mono text-[var(--silo-ink)]"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: '1 Month', months: 1 },
                { label: '6 Months', months: 6 },
                { label: '1 Year', months: 12 },
                { label: '5 Years', months: 60 },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => applyPresetMonths(p.months)}
                  className="border border-[var(--silo-border)] px-2.5 py-1.5 text-[11px] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                >
                  +{p.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1">Message Inside Capsule</label>
            <textarea
              rows={5}
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              placeholder="Write what you want your future self to read..."
              className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 p-3 text-[var(--silo-ink)] leading-relaxed focus:border-[var(--silo-accent)] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => void handleSaveCapsule(false)}
              className="border border-[var(--silo-border)] px-3.5 py-2 font-medium text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              Save as Draft
            </button>
            <button
              type="button"
              onClick={() => void handleSaveCapsule(true)}
              className="inline-flex items-center gap-1.5 silo-accent-bg px-4 py-2 font-semibold text-white cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Seal Time Capsule</span>
            </button>
          </div>
        </section>

        {/* Capsule Vault List */}
        <section className="space-y-3">
          <h2 className="text-xs font-mono uppercase tracking-wider text-[var(--silo-muted)]">
            Your Capsules ({sortedCapsules.length})
          </h2>

          {sortedCapsules.length === 0 ? (
            <div className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-6 text-center text-[var(--silo-muted)]">
              No time capsules yet. Create your first sealed letter above.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {sortedCapsules.map((cap) => {
                const isReady = (cap.state === 'sealed' || cap.state === 'waiting') && cap.openAt <= Date.now();
                const isSealedWaiting = (cap.state === 'sealed' || cap.state === 'waiting') && cap.openAt > Date.now();
                const statusLabel =
                  cap.state === 'draft'
                    ? 'Draft'
                    : cap.state === 'opened'
                      ? 'Opened'
                      : isReady
                        ? 'Ready to Open'
                        : 'Sealed & Waiting';

                return (
                  <div
                    key={cap.id}
                    className={`border p-4 space-y-3 bg-[var(--silo-surface)] ${
                      isReady ? 'border-[var(--silo-accent)]' : 'border-[var(--silo-border)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--silo-accent)]">
                          {statusLabel} · {cap.category}
                        </div>
                        <h3 className="mt-0.5 text-sm font-bold text-[var(--silo-ink)]">
                          {cap.title}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCapsule(cap.id)}
                        className="p-1 text-neutral-400 hover:text-rose-600 cursor-pointer"
                        aria-label="Delete capsule"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="text-[11px] font-mono text-[var(--silo-muted)]">
                      Opens: {new Date(cap.openAt).toLocaleDateString()} · {formatCountdown(cap.openAt)}
                    </div>

                    {cap.state === 'draft' && (
                      <button
                        type="button"
                        onClick={() => void handleSealDraft(cap)}
                        className="inline-flex items-center gap-1.5 silo-accent-bg px-3 py-1.5 font-semibold text-white cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Seal Now</span>
                      </button>
                    )}

                    {(isReady || cap.state === 'opened') && (
                      <button
                        type="button"
                        onClick={() => void handleOpenCapsule(cap, false)}
                        className="inline-flex items-center gap-1.5 silo-accent-bg px-3 py-1.5 font-semibold text-white cursor-pointer"
                      >
                        <LockOpen className="w-3.5 h-3.5" />
                        <span>{cap.state === 'opened' ? 'Read Again' : 'Open Time Capsule'}</span>
                      </button>
                    )}

                    {isSealedWaiting && (
                      <div className="space-y-2 pt-1">
                        {earlyConfirmId === cap.id ? (
                          <div className="border border-amber-500/60 bg-amber-50 dark:bg-amber-950/30 p-2.5 space-y-2">
                            <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-200">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>Break seal early? Type OPEN EARLY to confirm:</span>
                            </div>
                            <input
                              type="text"
                              value={earlyConfirmPhrase}
                              onChange={(e) => setEarlyConfirmPhrase(e.target.value)}
                              placeholder="OPEN EARLY"
                              className="w-full border border-amber-400 bg-white dark:bg-neutral-900 px-2 py-1 font-mono text-xs"
                            />
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={earlyConfirmPhrase.trim().toUpperCase() !== 'OPEN EARLY'}
                                onClick={() => void handleOpenCapsule(cap, true)}
                                className="bg-amber-700 px-2.5 py-1 font-semibold text-white disabled:opacity-40 cursor-pointer"
                              >
                                Confirm Break Seal
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEarlyConfirmId(null);
                                  setEarlyConfirmPhrase('');
                                }}
                                className="border border-[var(--silo-border)] px-2.5 py-1 cursor-pointer"
                              >
                                Keep Sealed
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setEarlyConfirmId(cap.id)}
                            className="text-[11px] text-[var(--silo-muted)] hover:text-amber-600 cursor-pointer"
                          >
                            Locked until open date · Break seal early?
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
};
