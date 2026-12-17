import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart3, BookOpen, CalendarDays, Flame, Hourglass, Timer } from 'lucide-react';
import {
  db,
  type JournalEntryRecord,
  type StoredDocumentRecord,
  type TimeCapsuleRecord,
  type WritingActivityRecord,
} from '../storage/db';

function toLocalDateKey(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

export function computeWritingStreaks(activeDates: Set<string>, referenceDate = new Date()): {
  currentStreak: number;
  longestStreak: number;
} {
  if (activeDates.size === 0) return { currentStreak: 0, longestStreak: 0 };

  const sorted = Array.from(activeDates).sort();
  let longest = 0;
  let run = 0;
  let prevTime: number | null = null;

  for (const dateStr of sorted) {
    const t = new Date(`${dateStr}T00:00:00Z`).getTime();
    if (prevTime !== null && Math.round((t - prevTime) / 86_400_000) === 1) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longest) longest = run;
    prevTime = t;
  }

  let current = 0;
  const cursor = new Date(referenceDate);
  cursor.setUTCHours(0, 0, 0, 0);
  const todayKey = cursor.toISOString().slice(0, 10);
  if (!activeDates.has(todayKey)) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  while (activeDates.has(cursor.toISOString().slice(0, 10))) {
    current += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  return { currentStreak: current, longestStreak: longest };
}

export const WritingStatsView: React.FC = () => {
  const documents = useLiveQuery(() => db.documents.toArray(), [], [] as StoredDocumentRecord[]);
  const journalEntries = useLiveQuery(() => db.journalEntries.toArray(), [], [] as JournalEntryRecord[]);
  const capsules = useLiveQuery(() => db.timeCapsules.toArray(), [], [] as TimeCapsuleRecord[]);
  const activities = useLiveQuery(() => db.writingActivity.toArray(), [], [] as WritingActivityRecord[]);

  const [windowMode, setWindowMode] = useState<'7d' | '30d'>('7d');

  const stats = useMemo(() => {
    const activeDocs = documents.filter((d) => !d.deletedAt);
    const activeJournals = journalEntries.filter((j) => !j.deletedAt);
    const activeCapsules = capsules.filter((c) => !c.deletedAt);

    const totalWords = activeDocs.reduce((acc, d) => acc + (d.wordCount || 0), 0);
    const totalFocusMin = activities.reduce((acc, a) => acc + (a.focusMinutes || 0), 0);
    const totalActivityWords = activities.reduce((acc, a) => acc + (a.wordsWritten || 0), 0);

    const activeDateSet = new Set<string>();
    const wordsByDate = new Map<string, number>();

    for (const a of activities) {
      if (a.wordsWritten > 0 || a.focusMinutes > 0) {
        activeDateSet.add(a.date);
        wordsByDate.set(a.date, (wordsByDate.get(a.date) ?? 0) + a.wordsWritten);
      }
    }
    for (const j of activeJournals) {
      activeDateSet.add(j.date);
    }
    for (const d of activeDocs) {
      activeDateSet.add(toLocalDateKey(d.updatedAt));
    }

    const streaks = computeWritingStreaks(activeDateSet);
    const daysCount = windowMode === '7d' ? 7 : 30;
    const chartBars: Array<{ date: string; label: string; words: number }> = [];
    for (let i = daysCount - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const docWordsToday = activeDocs
        .filter((doc) => toLocalDateKey(doc.updatedAt) === key)
        .reduce((acc, doc) => acc + (doc.wordCount || 0), 0);
      const val = Math.max(wordsByDate.get(key) ?? 0, docWordsToday);
      chartBars.push({
        date: key,
        label:
          daysCount === 7
            ? d.toLocaleDateString([], { weekday: 'short' })
            : d.toLocaleDateString([], { month: 'numeric', day: 'numeric' }),
        words: val,
      });
    }

    const maxBarWords = Math.max(100, ...chartBars.map((b) => b.words));
    const avgWordsPerDay =
      activeDateSet.size > 0
        ? Math.round(Math.max(totalWords, totalActivityWords) / Math.max(1, activeDateSet.size))
        : 0;

    return {
      docCount: activeDocs.length,
      totalWords,
      journalCount: activeJournals.length,
      capsuleCount: activeCapsules.length,
      sealedCapsules: activeCapsules.filter((c) => c.state !== 'draft').length,
      totalFocusMin,
      currentStreak: streaks.currentStreak,
      longestStreak: streaks.longestStreak,
      avgWordsPerDay,
      chartBars,
      maxBarWords,
    };
  }, [activities, capsules, documents, journalEntries, windowMode]);

  return (
    <main className="flex-1 overflow-y-auto bg-[var(--silo-canvas)] px-4 sm:px-8 py-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--silo-border)] pb-4">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[var(--silo-accent)]" />
              <h1 className="text-lg font-bold tracking-tight text-[var(--silo-ink)]">
                Writing Statistics
              </h1>
            </div>
            <p className="text-xs text-[var(--silo-muted)] mt-0.5">
              Quiet personal insights computed locally on your device.
            </p>
          </div>
          <div className="flex items-center border border-[var(--silo-border)] bg-[var(--silo-surface)] text-xs">
            <button
              type="button"
              onClick={() => setWindowMode('7d')}
              className={`px-3 py-1.5 cursor-pointer ${
                windowMode === '7d'
                  ? 'bg-[var(--silo-accent-soft)] font-semibold text-[var(--silo-ink)]'
                  : 'text-[var(--silo-muted)]'
              }`}
            >
              7 Days
            </button>
            <button
              type="button"
              onClick={() => setWindowMode('30d')}
              className={`border-l border-[var(--silo-border)] px-3 py-1.5 cursor-pointer ${
                windowMode === '30d'
                  ? 'bg-[var(--silo-accent-soft)] font-semibold text-[var(--silo-ink)]'
                  : 'text-[var(--silo-muted)]'
              }`}
            >
              30 Days
            </button>
          </div>
        </div>

        {/* Core Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-4">
            <div className="flex items-center justify-between text-xs text-[var(--silo-muted)]">
              <span>Total Words</span>
              <BookOpen className="w-4 h-4 text-[var(--silo-accent)]" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--silo-ink)]">
              {stats.totalWords.toLocaleString()}
            </div>
            <div className="mt-1 text-[11px] text-[var(--silo-muted)]">
              Across {stats.docCount} documents
            </div>
          </div>

          <div className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-4">
            <div className="flex items-center justify-between text-xs text-[var(--silo-muted)]">
              <span>Writing Streak</span>
              <Flame className="w-4 h-4 text-amber-500" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--silo-ink)]">
              {stats.currentStreak}d
            </div>
            <div className="mt-1 text-[11px] text-[var(--silo-muted)]">
              Longest: {stats.longestStreak} days
            </div>
          </div>

          <div className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-4">
            <div className="flex items-center justify-between text-xs text-[var(--silo-muted)]">
              <span>Daily Journal</span>
              <CalendarDays className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--silo-ink)]">
              {stats.journalCount}
            </div>
            <div className="mt-1 text-[11px] text-[var(--silo-muted)]">
              Avg ~{stats.avgWordsPerDay.toLocaleString()} words / active day
            </div>
          </div>

          <div className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-4">
            <div className="flex items-center justify-between text-xs text-[var(--silo-muted)]">
              <span>Focus &amp; Capsules</span>
              <Timer className="w-4 h-4 text-[var(--silo-accent)]" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--silo-ink)]">
              {stats.totalFocusMin}m
            </div>
            <div className="mt-1 text-[11px] text-[var(--silo-muted)] flex items-center gap-1">
              <Hourglass className="w-3 h-3" />
              <span>{stats.capsuleCount} capsules ({stats.sealedCapsules} sealed)</span>
            </div>
          </div>
        </div>

        {/* Daily Cadence Chart */}
        <section className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[var(--silo-ink)]">
              Recent Writing Activity ({windowMode === '7d' ? 'Last 7 Days' : 'Last 30 Days'})
            </h2>
            <span className="text-[11px] font-mono text-[var(--silo-muted)]">Words touched</span>
          </div>

          <div className="flex items-end gap-1.5 h-44 pt-4 border-b border-[var(--silo-border)] pb-2">
            {stats.chartBars.map((bar) => {
              const pct = bar.words > 0 ? Math.max(8, Math.round((bar.words / stats.maxBarWords) * 100)) : 2;
              return (
                <div key={bar.date} className="flex-1 flex flex-col items-center justify-end h-full group">
                  <div
                    title={`${bar.date}: ${bar.words} words`}
                    style={{ height: `${pct}%` }}
                    className={`w-full transition-all ${
                      bar.words > 0 ? 'silo-accent-bg opacity-85 group-hover:opacity-100' : 'bg-neutral-200 dark:bg-neutral-800'
                    }`}
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-[var(--silo-muted)]">
            <span>{stats.chartBars[0]?.label}</span>
            {stats.chartBars.length > 7 && (
              <span>{stats.chartBars[Math.floor(stats.chartBars.length / 2)]?.label}</span>
            )}
            <span>{stats.chartBars[stats.chartBars.length - 1]?.label}</span>
          </div>
        </section>
      </div>
    </main>
  );
};
