import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Laptop,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import {
  buildPairingMatrixCells,
  confirmAndConsumePairingSession,
  createInitiatorPairingSession,
  joinPairingSessionAsResponder,
  pollPairingSessionInitiator,
  type PairingSessionView,
} from '../services/pairingService';
import {
  listUserDevices,
  revokeUserDevice,
  type RemoteDeviceRecord,
} from '../services/syncService';
import { useSyncStore } from '../state/useStores';
import { getOrCreateDeviceMeta } from '../storage/db';

export const DevicesView: React.FC = () => {
  const { authUser } = useSyncStore();
  const [devices, setDevices] = useState<RemoteDeviceRecord[]>([]);
  const [currentDeviceId, setCurrentDeviceId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Pairing State
  const [pairingTab, setPairingTab] = useState<'show' | 'join'>('show');
  const [initiatorSession, setInitiatorSession] = useState<PairingSessionView | null>(null);
  const [initiatorPrivKey, setInitiatorPrivKey] = useState<CryptoKey | null>(null);
  const [joinInput, setJoinInput] = useState('');
  const [responderSas, setResponderSas] = useState<string | null>(null);
  const [pairingMsg, setPairingMsg] = useState<string | null>(null);

  const loadDevices = async () => {
    const meta = await getOrCreateDeviceMeta();
    setCurrentDeviceId(meta.deviceId);
    if (!authUser) return;
    setLoading(true);
    setError(null);
    try {
      const list = await listUserDevices();
      setDevices(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load devices.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDevices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser]);

  // Poll initiator pairing session while active and unconsumed
  useEffect(() => {
    if (!initiatorSession || !initiatorPrivKey || initiatorSession.consumed) return;
    const timer = window.setInterval(() => {
      void pollPairingSessionInitiator(
        initiatorSession.id,
        initiatorSession.challengeNonce,
        initiatorPrivKey,
      )
        .then((updated) => setInitiatorSession(updated))
        .catch(() => {});
    }, 2500);
    return () => window.clearInterval(timer);
  }, [initiatorSession, initiatorPrivKey]);

  const handleStartPairing = async () => {
    setError(null);
    setPairingMsg(null);
    try {
      const { session, ephemeralPrivateKey } = await createInitiatorPairingSession();
      setInitiatorSession(session);
      setInitiatorPrivKey(ephemeralPrivateKey);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create pairing session.');
    }
  };

  const handleConfirmInitiator = async () => {
    if (!initiatorSession) return;
    try {
      await confirmAndConsumePairingSession(initiatorSession.id);
      setInitiatorSession({ ...initiatorSession, confirmedByInitiator: true, consumed: true });
      setPairingMsg('Device pairing verified and completed.');
      await loadDevices();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not confirm pairing.');
    }
  };

  const handleJoinPairing = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPairingMsg(null);
    try {
      const { fingerprintCode } = await joinPairingSessionAsResponder(joinInput);
      setResponderSas(fingerprintCode);
      setPairingMsg('Compare this 6-digit code with your other device and confirm there.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pairing code rejected.');
    }
  };

  const matrix = initiatorSession ? buildPairingMatrixCells(initiatorSession.qrPayload) : null;

  return (
    <main className="flex-1 overflow-y-auto bg-[var(--silo-bg)] p-6 md:p-10">
      <div className="mx-auto max-w-4xl space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--silo-border)] pb-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--silo-ink)]">
              Devices &amp; QR Pairing
            </h1>
            <p className="text-xs text-[var(--silo-muted)] mt-1">
              Manage authorized devices and verify new devices via ephemeral ECDH P-256 key
              exchange.
            </p>
          </div>
          {authUser && (
            <button
              type="button"
              onClick={() => void loadDevices()}
              className="inline-flex items-center gap-1.5 border border-[var(--silo-border)] bg-[var(--silo-surface)] px-3 py-1.5 text-xs font-medium text-[var(--silo-ink)] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          )}
        </div>

        {!authUser && (
          <div className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-5 text-xs text-[var(--silo-muted)]">
            Sign in from the header <strong>Sync</strong> button to link and manage multiple
            devices. Your notes remain safely stored locally on this device either way.
          </div>
        )}

        {error && (
          <div className="border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Active Devices List */}
        {authUser && (
          <section className="space-y-3">
            <h2 className="text-xs font-mono uppercase tracking-wider text-[var(--silo-muted)]">
              Registered Devices
            </h2>
            <div className="divide-y divide-[var(--silo-border)] border border-[var(--silo-border)] bg-[var(--silo-surface)]">
              {devices.length === 0 ? (
                <div className="p-4 text-xs text-[var(--silo-muted)]">
                  No synced devices registered yet. Run Sync Now to register this browser.
                </div>
              ) : (
                devices.map((d) => {
                  const isCurrent = d.device_id === currentDeviceId;
                  const isRevoked = Boolean(d.revoked_at);
                  return (
                    <div
                      key={d.device_id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs"
                    >
                      <div className="flex items-center gap-3">
                        {d.platform === 'ios' || d.platform === 'android' ? (
                          <Smartphone className="w-4 h-4 text-[var(--silo-muted)]" />
                        ) : (
                          <Laptop className="w-4 h-4 text-[var(--silo-muted)]" />
                        )}
                        <div>
                          <div className="font-semibold text-[var(--silo-ink)]">
                            {d.device_name}
                            {isCurrent && (
                              <span className="ml-2 font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                                (This device)
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--silo-muted)] font-mono">
                            Last seen {new Date(d.last_seen_at).toLocaleString()}
                            {isRevoked ? ' · Revoked' : ''}
                          </div>
                        </div>
                      </div>
                      {!isCurrent && !isRevoked && (
                        <button
                          type="button"
                          onClick={() =>
                            void revokeUserDevice(d.device_id).then(() => loadDevices())
                          }
                          className="inline-flex items-center gap-1 border border-rose-500/40 px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Revoke</span>
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>
        )}

        {/* Authenticated QR Device Pairing */}
        {authUser && (
          <section className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--silo-border)] pb-3">
              <div className="flex items-center gap-2">
                <QrCode className="w-4 h-4 text-[var(--silo-accent)]" />
                <h2 className="font-bold text-sm text-[var(--silo-ink)]">
                  Authenticated Device Pairing
                </h2>
              </div>
              <div className="flex border border-[var(--silo-border)] p-0.5 bg-neutral-100 dark:bg-neutral-900">
                <button
                  type="button"
                  onClick={() => setPairingTab('show')}
                  className={`px-3 py-1 cursor-pointer ${
                    pairingTab === 'show'
                      ? 'bg-[var(--silo-surface)] font-semibold text-[var(--silo-ink)]'
                      : 'text-[var(--silo-muted)]'
                  }`}
                >
                  Generate Pairing Code
                </button>
                <button
                  type="button"
                  onClick={() => setPairingTab('join')}
                  className={`px-3 py-1 cursor-pointer ${
                    pairingTab === 'join'
                      ? 'bg-[var(--silo-surface)] font-semibold text-[var(--silo-ink)]'
                      : 'text-[var(--silo-muted)]'
                  }`}
                >
                  Pair This Device
                </button>
              </div>
            </div>

            {pairingMsg && (
              <div className="border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{pairingMsg}</span>
              </div>
            )}

            {pairingTab === 'show' ? (
              <div className="space-y-4">
                <p className="text-[var(--silo-muted)] leading-relaxed">
                  Starts an ephemeral 5-minute ECDH P-256 verification session. Zero vault keys or
                  auth tokens are embedded in the pairing code or matrix.
                </p>

                {!initiatorSession ? (
                  <button
                    type="button"
                    onClick={() => void handleStartPairing()}
                    className="silo-accent-bg px-4 py-2 font-semibold text-white cursor-pointer"
                  >
                    Start Pairing Session
                  </button>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                    {matrix && (
                      <div className="md:col-span-4 flex flex-col items-center border border-[var(--silo-border)] bg-white p-4">
                        <svg
                          viewBox="0 0 21 21"
                          className="w-36 h-36"
                          role="img"
                          aria-label="Device pairing verification matrix"
                        >
                          {matrix.map((row, r) =>
                            row.map((on, c) =>
                              on ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0a0a0a" /> : null,
                            ),
                          )}
                        </svg>
                        <span className="mt-2 font-mono text-[10px] text-neutral-600">
                          Expires {new Date(initiatorSession.expiresAt).toLocaleTimeString()}
                        </span>
                      </div>
                    )}

                    <div className="md:col-span-8 space-y-3">
                      <div>
                        <div className="text-[11px] font-mono uppercase text-[var(--silo-muted)]">
                          One-Time Pairing Code
                        </div>
                        <div className="mt-1 select-all border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 p-2 font-mono text-xs break-all">
                          {`${initiatorSession.id}:${initiatorSession.challengeNonce}`}
                        </div>
                      </div>

                      {initiatorSession.fingerprintCode ? (
                        <div className="border border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] p-3 space-y-2">
                          <div className="flex items-center gap-2 font-semibold text-[var(--silo-ink)]">
                            <ShieldCheck className="w-4 h-4 text-emerald-600" />
                            <span>Verify 6-Digit Security Code on Both Devices:</span>
                          </div>
                          <div className="font-mono text-2xl font-bold tracking-[0.25em] text-[var(--silo-ink)]">
                            {initiatorSession.fingerprintCode}
                          </div>
                          {!initiatorSession.consumed && (
                            <button
                              type="button"
                              onClick={() => void handleConfirmInitiator()}
                              className="silo-accent-bg px-4 py-1.5 font-semibold text-white cursor-pointer"
                            >
                              Codes Match — Confirm Pairing
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="text-[var(--silo-muted)]">
                          Waiting for your second device to enter this pairing code...
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <form onSubmit={(e) => void handleJoinPairing(e)} className="space-y-3 max-w-md">
                <p className="text-[var(--silo-muted)]">
                  Paste the one-time pairing code (`sessionId:nonce`) or QR JSON payload from your
                  first signed-in device.
                </p>
                <input
                  type="text"
                  required
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value)}
                  placeholder="session-uuid:NONCE123"
                  className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2 font-mono text-xs text-[var(--silo-ink)] focus:border-[var(--silo-accent)] focus:outline-none"
                />
                <button
                  type="submit"
                  className="silo-accent-bg px-4 py-2 font-semibold text-white cursor-pointer"
                >
                  Verify &amp; Compute Code
                </button>
                {responderSas && (
                  <div className="border border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] p-3">
                    <div className="text-[11px] font-semibold">6-Digit Verification Code</div>
                    <div className="mt-1 font-mono text-2xl font-bold tracking-[0.25em]">
                      {responderSas}
                    </div>
                  </div>
                )}
              </form>
            )}

            <div className="pt-2 border-t border-[var(--silo-border)] flex items-start gap-2 text-[11px] text-[var(--silo-muted)]">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                You will still enter your personal Vault passphrase locally on the new device to
                unwrap your AES-256-GCM encryption key.
              </span>
            </div>
          </section>
        )}
      </div>
    </main>
  );
};
