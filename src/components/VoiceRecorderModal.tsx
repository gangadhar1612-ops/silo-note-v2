import React, { useEffect, useRef, useState } from 'react';
import { Mic, Pause, Play, Save, Square, Trash2, X } from 'lucide-react';
import { useSyncStore, useVaultStore } from '../state/useStores';
import { db, enqueueSyncOperation, type AttachmentRecord } from '../storage/db';
import { workerEncryptBytes } from '../workers/workerClient';

interface VoiceRecorderModalProps {
  open: boolean;
  docId: string | null;
  docVaultId?: string | null;
  onClose: () => void;
}

export const VoiceRecorderModal: React.FC<VoiceRecorderModalProps> = ({
  open,
  docId,
  docVaultId = null,
  onClose,
}) => {
  const { vaultEnabled, unlocked, unlockedVaultIds } = useVaultStore();
  const { authUser } = useSyncStore();

  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused' | 'recorded'>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [title, setTitle] = useState(() => `Voice Note ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);

  const cleanupMedia = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
  };

  useEffect(() => {
    if (!open) {
      cleanupMedia();
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
      setAudioBlob(null);
      setRecordingState('idle');
      setElapsedSec(0);
      setError(null);
    } else {
      setTitle(`Voice Note ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
    }
    return () => {
      cleanupMedia();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const isLocked =
    (vaultEnabled && !unlocked) || Boolean(docVaultId && !unlockedVaultIds.includes(docVaultId));

  const startRecording = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Audio recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        const url = URL.createObjectURL(blob);
        setAudioBlob(blob);
        setAudioUrl(url);
        setRecordingState('recorded');
        cleanupMedia();
      };

      recorder.start(250);
      setElapsedSec(0);
      setRecordingState('recording');
      timerRef.current = window.setInterval(() => {
        setElapsedSec((s) => s + 1);
      }, 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Microphone permission denied.');
    }
  };

  const pauseOrResume = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (recordingState === 'recording' && rec.state === 'recording') {
      rec.pause();
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setRecordingState('paused');
    } else if (recordingState === 'paused' && rec.state === 'paused') {
      rec.resume();
      timerRef.current = window.setInterval(() => {
        setElapsedSec((s) => s + 1);
      }, 1000);
      setRecordingState('recording');
    }
  };

  const stopRecording = () => {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
  };

  const discardRecording = () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl(null);
    setAudioBlob(null);
    setElapsedSec(0);
    setRecordingState('idle');
  };

  const saveVoiceNote = async () => {
    if (!audioBlob) return;
    if (isLocked) {
      setError('Unlock your notes or Private Vault first.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const buffer = await audioBlob.arrayBuffer();
      const id = crypto.randomUUID();
      const now = Date.now();
      const cleanName = `${(title.trim() || 'Voice Note').replace(/[^a-zA-Z0-9 _-]/g, '')}.webm`;
      const shouldEncrypt = Boolean(docVaultId) || (vaultEnabled && unlocked);

      let rec: AttachmentRecord;
      if (shouldEncrypt) {
        const enc = await workerEncryptBytes(`attachment:${id}`, buffer, docVaultId ?? null);
        rec = {
          id,
          docId,
          name: cleanName,
          mimeType: audioBlob.type || 'audio/webm',
          sizeBytes: audioBlob.size,
          kind: 'audio',
          durationSec: elapsedSec,
          createdAt: now,
          updatedAt: now,
          encrypted: true,
          vaultId: docVaultId ?? null,
          iv: enc.iv,
          ciphertext: enc.ciphertext,
          downloadedLocally: true,
          deletedAt: null,
          localVersion: 1,
          serverVersion: 0,
          syncStatus: authUser && !docVaultId ? 'pending' : 'local-only',
          ownerUserId: authUser?.id ?? null,
        };
      } else {
        rec = {
          id,
          docId,
          name: cleanName,
          mimeType: audioBlob.type || 'audio/webm',
          sizeBytes: audioBlob.size,
          kind: 'audio',
          durationSec: elapsedSec,
          createdAt: now,
          updatedAt: now,
          encrypted: false,
          vaultId: null,
          plainData: buffer,
          downloadedLocally: true,
          deletedAt: null,
          localVersion: 1,
          serverVersion: 0,
          syncStatus: authUser ? 'pending' : 'local-only',
          ownerUserId: authUser?.id ?? null,
        };
      }

      await db.attachments.put(rec);
      if (authUser && !docVaultId) {
        await enqueueSyncOperation('attachment', id, 'upsert');
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save voice note.');
    } finally {
      setSaving(false);
    }
  };

  const formattedTime = `${String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:${String(
    elapsedSec % 60,
  ).padStart(2, '0')}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/65 p-4">
      <div className="w-full max-w-md border border-neutral-900 dark:border-neutral-700 bg-[var(--silo-surface)] p-5 text-xs">
        <div className="flex items-center justify-between border-b border-[var(--silo-border)] pb-3">
          <div className="flex items-center gap-2">
            <Mic className="w-4 h-4 text-[var(--silo-accent)]" />
            <h2 className="text-base font-bold text-[var(--silo-ink)]">Offline Voice Note</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[var(--silo-muted)] hover:text-[var(--silo-ink)] cursor-pointer"
            aria-label="Close voice recorder"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-3 text-[11px] text-[var(--silo-muted)]">
          Recorded directly on your device using browser audio. Nothing is sent to speech servers.
        </p>

        <div className="mt-4 border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900/50 p-5 text-center space-y-4">
          <div className="font-mono text-3xl font-bold tabular-nums text-[var(--silo-ink)]">
            {formattedTime}
          </div>

          {recordingState === 'idle' && (
            <button
              type="button"
              onClick={() => void startRecording()}
              className="inline-flex items-center gap-2 silo-accent-bg px-5 py-2.5 font-semibold text-white cursor-pointer"
            >
              <Mic className="w-4 h-4" />
              <span>Start Recording</span>
            </button>
          )}

          {(recordingState === 'recording' || recordingState === 'paused') && (
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={pauseOrResume}
                className="inline-flex items-center gap-1.5 border border-[var(--silo-border)] bg-[var(--silo-surface)] px-4 py-2 font-medium text-[var(--silo-ink)] cursor-pointer"
              >
                {recordingState === 'recording' ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    <span>Resume</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex items-center gap-1.5 bg-rose-700 px-4 py-2 font-semibold text-white cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop</span>
              </button>
            </div>
          )}

          {recordingState === 'recorded' && audioUrl && (
            <div className="space-y-3 text-left">
              <audio src={audioUrl} controls className="w-full" />
              <div>
                <label className="block font-medium mb-1">Recording Name</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full border border-[var(--silo-border)] bg-[var(--silo-surface)] px-3 py-1.5 text-[var(--silo-ink)]"
                />
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={discardRecording}
                  className="inline-flex items-center gap-1 border border-[var(--silo-border)] px-3 py-1.5 text-rose-600 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Discard</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveVoiceNote()}
                  className="inline-flex items-center gap-1.5 silo-accent-bg px-4 py-1.5 font-semibold text-white cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving...' : 'Attach Voice Note'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {error && <p className="mt-3 text-rose-600">{error}</p>}
      </div>
    </div>
  );
};
