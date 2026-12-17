import React, { useEffect, useState } from 'react';
import { BellOff, BellRing, Pause, Play, RotateCcw, Timer, X } from 'lucide-react';
import { recordWritingActivity, type ThemeMode } from '../storage/db';
import { useWorkspaceStore } from '../state/useStores';

interface SanctuaryFocusOverlayProps {
  open: boolean;
  onClose: () => void;
}

const PRESETS = [15, 25, 45];

export const SanctuaryFocusOverlay: React.FC<SanctuaryFocusOverlayProps> = ({ open, onClose }) => {
  const {
    focusTimerActive,
    focusDurationMin,
    focusRemainingSec,
    focusNotificationsOff,
    themeMode,
    setThemeMode,
    setFocusTimer,
  } = useWorkspaceStore();

  const [customMin, setCustomMin] = useState(String(focusDurationMin));
  const [completedBanner, setCompletedBanner] = useState<string | null>(null);

  useEffect(() => {
    if (!focusTimerActive) return;

    const id = window.setInterval(() => {
      const state = useWorkspaceStore.getState();
      if (!state.focusTimerActive) return;
      if (state.focusRemainingSec <= 1) {
        const loggedMin = state.focusDurationMin;
        state.setFocusTimer({
          focusTimerActive: false,
          focusRemainingSec: state.focusDurationMin * 60,
        });
        void recordWritingActivity(0, loggedMin);
        setCompletedBanner(`Logged ${loggedMin} calm focus minutes.`);
        if (!state.focusNotificationsOff && 'Notification' in window && Notification.permission === 'granted') {
          try {
            new Notification('SILO-BOOK Focus Session Complete', {
              body: `You completed ${loggedMin} minutes of distraction-free writing.`,
            });
          } catch {
            // Ignore browser notification failure
          }
        }
      } else {
        state.setFocusTimer({ focusRemainingSec: state.focusRemainingSec - 1 });
      }
    }, 1000);

    return () => window.clearInterval(id);
  }, [focusTimerActive]);

  if (!open) return null;

  const mins = Math.floor(focusRemainingSec / 60);
  const secs = focusRemainingSec % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  const selectPreset = (minutes: number) => {
    setCompletedBanner(null);
    setCustomMin(String(minutes));
    setFocusTimer({
      focusTimerActive: false,
      focusDurationMin: minutes,
      focusRemainingSec: minutes * 60,
    });
  };

  const handleToggleNotifications = async () => {
    if (focusNotificationsOff && 'Notification' in window && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {
        // Fallback silently
      }
    }
    setFocusTimer({ focusNotificationsOff: !focusNotificationsOff });
  };

  const applyCustomMinutes = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Math.min(180, Math.max(1, Number(customMin) || 25));
    selectPreset(parsed);
  };

  return (
    <div className="fixed bottom-16 right-4 z-40 w-80 border border-neutral-900 dark:border-neutral-700 bg-[var(--silo-surface)] p-4 text-xs shadow-lg">
      <div className="flex items-center justify-between border-b border-[var(--silo-border)] pb-2.5">
        <div className="flex items-center gap-1.5 font-semibold text-[var(--silo-ink)]">
          <Timer className="w-4 h-4 text-[var(--silo-accent)]" />
          <span>Sanctuary Focus Session</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 text-[var(--silo-muted)] hover:text-[var(--silo-ink)] cursor-pointer"
          aria-label="Close focus timer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="py-4 text-center">
        <div className="font-mono text-4xl font-bold tracking-tight tabular-nums text-[var(--silo-ink)]">
          {formatted}
        </div>
        <div className="mt-3 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCompletedBanner(null);
              setFocusTimer({ focusTimerActive: !focusTimerActive });
            }}
            className="inline-flex items-center gap-1.5 silo-accent-bg px-4 py-1.5 font-semibold text-white cursor-pointer"
          >
            {focusTimerActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{focusTimerActive ? 'Pause' : 'Start'}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setFocusTimer({
                focusTimerActive: false,
                focusRemainingSec: focusDurationMin * 60,
              })
            }
            className="inline-flex items-center gap-1 border border-[var(--silo-border)] px-3 py-1.5 text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      <div className="space-y-3 border-t border-[var(--silo-border)] pt-3">
        <div className="flex items-center justify-between gap-1">
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => selectPreset(p)}
              className={`flex-1 border py-1 font-mono cursor-pointer ${
                focusDurationMin === p
                  ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] font-semibold text-[var(--silo-ink)]'
                  : 'border-[var(--silo-border)] text-[var(--silo-muted)] hover:text-[var(--silo-ink)]'
              }`}
            >
              {p}m
            </button>
          ))}
        </div>

        <form onSubmit={applyCustomMinutes} className="flex items-center gap-1.5">
          <input
            type="number"
            min={1}
            max={180}
            value={customMin}
            onChange={(e) => setCustomMin(e.target.value)}
            aria-label="Custom focus minutes"
            className="w-20 border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-2 py-1 font-mono text-[var(--silo-ink)]"
          />
          <button
            type="submit"
            className="border border-[var(--silo-border)] px-2.5 py-1 font-medium text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            Set Custom
          </button>
        </form>

        <div>
          <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--silo-muted)] mb-1">
            Ambient Writing Theme
          </div>
          <div className="grid grid-cols-4 gap-1">
            {(['light', 'dark', 'reading', 'focus'] as ThemeMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setThemeMode(mode)}
                className={`border py-1 capitalize cursor-pointer ${
                  themeMode === mode
                    ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] font-semibold text-[var(--silo-ink)]'
                    : 'border-[var(--silo-border)] text-[var(--silo-muted)]'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleToggleNotifications()}
          className="w-full flex items-center justify-between border border-[var(--silo-border)] px-2.5 py-1.5 text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            {focusNotificationsOff ? (
              <BellOff className="w-3.5 h-3.5 text-[var(--silo-muted)]" />
            ) : (
              <BellRing className="w-3.5 h-3.5 text-[var(--silo-accent)]" />
            )}
            <span>Session Chime Notification</span>
          </span>
          <span className="font-mono text-[10px] text-[var(--silo-muted)]">
            {focusNotificationsOff ? 'Muted' : 'On'}
          </span>
        </button>

        {completedBanner && (
          <div className="border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 p-2 text-emerald-800 dark:text-emerald-200 font-medium">
            {completedBanner}
          </div>
        )}
      </div>
    </div>
  );
};
