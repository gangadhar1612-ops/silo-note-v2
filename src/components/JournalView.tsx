import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Heart,
  Hourglass,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useSyncStore } from '../state/useStores';
import {
  db,
  enqueueSyncOperation,
  recordWritingActivity,
  type JournalEntryRecord,
  type StoredDocumentRecord,
  type TimeCapsuleRecord,
} from '../storage/db';
import { countWordsAndGraphemes } from '../editor/core/segmenter';

interface JournalViewProps {
  onOpenDoc?: (docId: string) => void;
}

const MOOD_OPTIONS = [
  'Calm',
  'Grateful',
  'Reflective',
  'Focused',
  'Energized',
  'Hopeful',
  'Tired',
  'Heavy',
];

const STATIC_PROMPTS = [
  'What felt most alive or honest about today?',
  'What am I glad I noticed before the day ended?',
  'What can I gently let go of tonight?',
  'Who or what brought warmth into my day?',
  'What small win deserves recognition today?',
];

export const JournalView: React.FC<JournalViewProps> = ({ onOpenDoc }) => {
  const { authUser } = useSyncStore();
  const entries = useLiveQuery(
    () => db.journalEntries.filter((j) => !j.deletedAt).toArray(),
    [],
    [] as JournalEntryRecord[],
  );
  const documents = useLiveQuery(
    () => db.documents.filter((d) => !d.deletedAt).toArray(),
    [],
    [] as StoredDocumentRecord[],
  );
  const capsules = useLiveQuery(
    () => db.timeCapsules.filter((c) => !c.deletedAt).toArray(),
    [],
    [] as TimeCapsuleRecord[],
  );

  const [subTab, setSubTab] = useState<'daily' | 'calendar' | 'timeline'>('daily');
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });

  // Entry composer state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [mood, setMood] = useState('Calm');
  const [highlights, setHighlights] = useState('');
  const [gratitude, setGratitude] = useState('');
  const [reflection, setReflection] = useState('');
  const [timelineFilter, setTimelineFilter] = useState<'all' | 'journal' | 'milestone' | 'capsule' | 'note'>('all');
  const [savedToast, setSavedToast] = useState<string | null>(null);

  const dayEntries = useMemo(
    () => entries.filter((e) => e.date === selectedDate).sort((a, b) => b.updatedAt - a.updatedAt),
    [entries, selectedDate],
  );

  const entryDatesSet = useMemo(() => new Set(entries.map((e) => e.date)), [entries]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setMood('Calm');
    setHighlights('');
    setGratitude('');
    setReflection('');
  };

  const loadEntryForEdit = (entry: JournalEntryRecord) => {
    setEditingId(entry.id);
    setTitle(entry.title);
    setMood(entry.mood || 'Calm');
    setHighlights(entry.highlights);
    setGratitude(entry.gratitude);
    setReflection(entry.reflection);
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = Date.now();
    const id = editingId ?? crypto.randomUUID();
    const existing = editingId ? await db.journalEntries.get(editingId) : undefined;
    const queue = Boolean(authUser);

    const record: JournalEntryRecord = {
      id,
      date: selectedDate,
      title: title.trim() || `Journal — ${selectedDate}`,
      mood,
      highlights: highlights.trim(),
      gratitude: gratitude.trim(),
      reflection: reflection.trim(),
      docId: existing?.docId ?? null,
      tags: existing?.tags ?? [],
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      encrypted: false,
      deletedAt: null,
      localVersion: (existing?.localVersion ?? 0) + 1,
      serverVersion: existing?.serverVersion ?? 0,
      syncStatus: queue ? 'pending' : 'local-only',
      ownerUserId: existing?.ownerUserId ?? authUser?.id ?? null,
    };

    await db.journalEntries.put(record);
    if (queue) {
      await enqueueSyncOperation('journal', record.id, 'upsert');
    }

    const totalText = `${record.title} ${record.highlights} ${record.gratitude} ${record.reflection}`;
    const { words } = countWordsAndGraphemes(totalText);
    if (words > 0) {
      await recordWritingActivity(words, 0);
    }

    resetForm();
    setSavedToast('Entry saved on this device.');
    window.setTimeout(() => setSavedToast(null), 2500);
  };

  const handleDeleteEntry = async (id: string) => {
    const existing = await db.journalEntries.get(id);
    if (!existing) return;
    const now = Date.now();
    const queue = Boolean(authUser);
    await db.journalEntries.put({
      ...existing,
      deletedAt: now,
      updatedAt: now,
      localVersion: (existing.localVersion ?? 0) + 1,
      syncStatus: queue ? 'pending' : 'local-only',
    });
    await db.tombstones.put({
      id: `journal:${id}`,
      entityType: 'journal',
      entityId: id,
      deletedAt: now,
      ownerUserId: existing.ownerUserId ?? authUser?.id ?? null,
    });
    if (queue) {
      await enqueueSyncOperation('journal', id, 'delete');
    }
    if (editingId === id) resetForm();
  };

  const shiftSelectedDate = (deltaDays: number) => {
    const d = new Date(`${selectedDate}T12:00:00`);
    d.setDate(d.getDate() + deltaDays);
    setSelectedDate(d.toISOString().slice(0, 10));
    resetForm();
  };

  // Calendar grid generation
  const calendarDays = useMemo(() => {
    const first = new Date(calendarMonth.year, calendarMonth.month, 1);
    const startWeekday = first.getDay();
    const daysInMonth = new Date(calendarMonth.year, calendarMonth.month + 1, 0).getDate();
    const cells: Array<{ dateStr: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < startWeekday; i++) cells.push({ dateStr: null, dayNum: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const mStr = String(calendarMonth.month + 1).padStart(2, '0');
      const dStr = String(d).padStart(2, '0');
      cells.push({ dateStr: `${calendarMonth.year}-${mStr}-${dStr}`, dayNum: d });
    }
    return cells;
  }, [calendarMonth]);

  // Unified Personal Timeline
  const timelineItems = useMemo(() => {
    const items: Array<{
      id: string;
      kind: 'journal' | 'milestone' | 'capsule' | 'note';
      timestamp: number;
      title: string;
      subtitle: string;
      docId?: string;
    }> = [];

    for (const j of entries) {
      items.push({
        id: `j-${j.id}`,
        kind: 'journal',
        timestamp: new Date(`${j.date}T12:00:00`).getTime(),
        title: j.title,
        subtitle: `${j.date} · Mood: ${j.mood}${j.highlights ? ` · ${j.highlights.slice(0, 80)}` : ''}`,
      });
    }
    for (const c of capsules) {
      items.push({
        id: `c-${c.id}`,
        kind: 'capsule',
        timestamp: c.createdAt,
        title: `Time Capsule: ${c.title}`,
        subtitle: `${c.state.toUpperCase()} · Opens ${new Date(c.openAt).toLocaleDateString()}`,
      });
    }
    for (const d of documents) {
      const kind = d.isMilestone || d.docType === 'milestone' ? 'milestone' : 'note';
      items.push({
        id: `d-${d.id}`,
        kind,
        timestamp: d.createdAt,
        title: d.title || 'Untitled Document',
        subtitle: `${kind === 'milestone' ? 'Milestone' : 'Document'} · ${d.wordCount} words`,
        docId: d.id,
      });
    }

    return items
      .filter((i) => timelineFilter === 'all' || i.kind === timelineFilter)
      .sort((a, b) => b.timestamp - a.timestamp);
  }, [entries, capsules, documents, timelineFilter]);

  return (
    <main className="flex-1 overflow-y-auto bg-[var(--silo-bg)] p-6 md:p-10">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--silo-border)] pb-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--silo-ink)]">
              Daily Journal &amp; Personal Timeline
            </h1>
            <p className="text-xs text-[var(--silo-muted)] mt-0.5">
              Private daily reflections, gratitude, calendar history, and life milestones.
            </p>
          </div>

          <div className="flex items-center border border-[var(--silo-border)] bg-[var(--silo-surface)] p-0.5 text-xs">
            {(
              [
                { id: 'daily', label: 'Daily Entry' },
                { id: 'calendar', label: 'Calendar' },
                { id: 'timeline', label: 'Timeline' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3 py-1.5 cursor-pointer ${
                  subTab === t.id
                    ? 'silo-accent-bg text-white font-semibold'
                    : 'text-[var(--silo-muted)] hover:text-[var(--silo-ink)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {subTab === 'daily' && (
          <div className="space-y-6 text-xs">
            {/* Date Navigator */}
            <div className="flex flex-wrap items-center justify-between gap-3 border border-[var(--silo-border)] bg-[var(--silo-surface)] px-4 py-2.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => shiftSelectedDate(-1)}
                  className="p-1 border border-[var(--silo-border)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                  aria-label="Previous day"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => {
                    if (e.target.value) {
                      setSelectedDate(e.target.value);
                      resetForm();
                    }
                  }}
                  aria-label="Journal date"
                  className="border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-2.5 py-1 font-mono text-xs text-[var(--silo-ink)]"
                />
                <button
                  type="button"
                  onClick={() => shiftSelectedDate(1)}
                  className="p-1 border border-[var(--silo-border)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                  aria-label="Next day"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedDate(new Date().toISOString().slice(0, 10));
                  resetForm();
                }}
                className="text-xs font-semibold text-[var(--silo-accent)] hover:underline cursor-pointer"
              >
                Jump to Today
              </button>
            </div>

            {savedToast && (
              <div className="border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-emerald-800 dark:text-emerald-200">
                {savedToast}
              </div>
            )}

            {/* Composer Form */}
            <form
              onSubmit={(e) => void handleSaveEntry(e)}
              className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-sm text-[var(--silo-ink)]">
                  {editingId ? 'Edit Journal Entry' : `New Entry for ${selectedDate}`}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    const p = STATIC_PROMPTS[Math.floor(Math.random() * STATIC_PROMPTS.length)];
                    setReflection((prev) => (prev ? `${prev}\n\nPrompt: ${p}\n` : `Prompt: ${p}\n`));
                  }}
                  className="inline-flex items-center gap-1 border border-[var(--silo-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3 text-[var(--silo-accent)]" />
                  <span>Insert Prompt</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label className="block font-medium mb-1">Entry Title</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={`Journal — ${selectedDate}`}
                    className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-[var(--silo-ink)] focus:border-[var(--silo-accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Mood Label</label>
                  <select
                    value={mood}
                    onChange={(e) => setMood(e.target.value)}
                    className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-[var(--silo-ink)]"
                  >
                    {MOOD_OPTIONS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Daily Highlights</label>
                  <textarea
                    rows={3}
                    value={highlights}
                    onChange={(e) => setHighlights(e.target.value)}
                    placeholder="Key moments or conversations worth remembering..."
                    className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 p-2.5 text-[var(--silo-ink)] focus:border-[var(--silo-accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1 inline-flex items-center gap-1">
                    <Heart className="w-3 h-3 text-rose-500" />
                    <span>Gratitude</span>
                  </label>
                  <textarea
                    rows={3}
                    value={gratitude}
                    onChange={(e) => setGratitude(e.target.value)}
                    placeholder="What are you thankful for today?"
                    className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 p-2.5 text-[var(--silo-ink)] focus:border-[var(--silo-accent)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1">Reflections &amp; Thoughts</label>
                <textarea
                  rows={5}
                  value={reflection}
                  onChange={(e) => setReflection(e.target.value)}
                  placeholder="Write freely at your own pace..."
                  className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 p-3 text-[var(--silo-ink)] leading-relaxed focus:border-[var(--silo-accent)] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                {editingId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="border border-[var(--silo-border)] px-3 py-2 font-medium cursor-pointer"
                  >
                    New Entry Instead
                  </button>
                )}
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 silo-accent-bg px-4 py-2 font-semibold text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{editingId ? 'Update Entry' : 'Save Journal Entry'}</span>
                </button>
              </div>
            </form>

            {/* Entries for Selected Date */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-mono uppercase tracking-wider text-[var(--silo-muted)]">
                Entries on {selectedDate} ({dayEntries.length})
              </h3>
              {dayEntries.length === 0 ? (
                <div className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-5 text-center text-[var(--silo-muted)]">
                  No entries recorded for this date yet.
                </div>
              ) : (
                dayEntries.map((item) => (
                  <div
                    key={item.id}
                    className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-bold text-sm text-[var(--silo-ink)]">{item.title}</div>
                        <div className="text-[11px] font-mono text-[var(--silo-muted)]">
                          Mood: {item.mood} · {new Date(item.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => loadEntryForEdit(item)}
                          className="border border-[var(--silo-border)] px-2.5 py-1 text-[11px] font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteEntry(item.id)}
                          className="p-1 text-neutral-400 hover:text-rose-600 cursor-pointer"
                          aria-label="Delete entry"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    {item.highlights && (
                      <p className="text-[var(--silo-ink)]">
                        <strong>Highlights:</strong> {item.highlights}
                      </p>
                    )}
                    {item.gratitude && (
                      <p className="text-[var(--silo-ink)]">
                        <strong>Gratitude:</strong> {item.gratitude}
                      </p>
                    )}
                    {item.reflection && (
                      <p className="whitespace-pre-wrap text-[var(--silo-ink)] leading-relaxed">
                        {item.reflection}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {subTab === 'calendar' && (
          <div className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() =>
                  setCalendarMonth((prev) =>
                    prev.month === 0
                      ? { year: prev.year - 1, month: 11 }
                      : { year: prev.year, month: prev.month - 1 },
                  )
                }
                className="border border-[var(--silo-border)] p-1.5 cursor-pointer"
                aria-label="Previous month"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-sm font-bold text-[var(--silo-ink)]">
                {new Date(calendarMonth.year, calendarMonth.month, 1).toLocaleDateString([], {
                  month: 'long',
                  year: 'numeric',
                })}
              </div>
              <button
                type="button"
                onClick={() =>
                  setCalendarMonth((prev) =>
                    prev.month === 11
                      ? { year: prev.year + 1, month: 0 }
                      : { year: prev.year, month: prev.month + 1 },
                  )
                }
                className="border border-[var(--silo-border)] p-1.5 cursor-pointer"
                aria-label="Next month"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center font-mono text-[10px] uppercase text-[var(--silo-muted)]">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {calendarDays.map((cell, idx) => {
                if (!cell.dateStr) {
                  return <div key={`empty-${idx}`} className="h-14 border border-transparent" />;
                }
                const hasEntry = entryDatesSet.has(cell.dateStr);
                const isSelected = cell.dateStr === selectedDate;
                return (
                  <button
                    key={cell.dateStr}
                    type="button"
                    onClick={() => {
                      setSelectedDate(cell.dateStr!);
                      setSubTab('daily');
                    }}
                    className={`h-14 border p-1.5 flex flex-col justify-between text-left cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] font-bold'
                        : 'border-[var(--silo-border)] hover:bg-neutral-100 dark:hover:bg-neutral-900'
                    }`}
                  >
                    <span className="font-mono text-[11px]">{cell.dayNum}</span>
                    {hasEntry && (
                      <span className="text-[10px] font-medium text-[var(--silo-accent)]">
                        Entry
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {subTab === 'timeline' && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All Events' },
                  { id: 'journal', label: 'Journal' },
                  { id: 'milestone', label: 'Milestones' },
                  { id: 'capsule', label: 'Time Capsules' },
                  { id: 'note', label: 'Notes' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTimelineFilter(f.id)}
                  className={`border px-3 py-1.5 cursor-pointer ${
                    timelineFilter === f.id
                      ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] font-semibold'
                      : 'border-[var(--silo-border)] bg-[var(--silo-surface)] text-[var(--silo-muted)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {timelineItems.length === 0 ? (
              <div className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-6 text-center text-[var(--silo-muted)]">
                Your timeline will fill naturally as you write journal entries, notes, and capsules.
              </div>
            ) : (
              <div className="divide-y divide-[var(--silo-border)] border border-[var(--silo-border)] bg-[var(--silo-surface)]">
                {timelineItems.map((item) => (
                  <div key={item.id} className="flex items-start justify-between gap-4 p-4">
                    <div className="flex items-start gap-3">
                      {item.kind === 'capsule' ? (
                        <Hourglass className="w-4 h-4 text-[var(--silo-accent)] mt-0.5 shrink-0" />
                      ) : item.kind === 'journal' ? (
                        <CalendarDays className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                      ) : (
                        <Clock className="w-4 h-4 text-[var(--silo-muted)] mt-0.5 shrink-0" />
                      )}
                      <div>
                        <div className="font-semibold text-[var(--silo-ink)]">{item.title}</div>
                        <div className="mt-0.5 text-[11px] text-[var(--silo-muted)]">
                          {item.subtitle}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono text-[11px] text-[var(--silo-muted)]">
                        {new Date(item.timestamp).toLocaleDateString()}
                      </span>
                      {item.docId && onOpenDoc && (
                        <button
                          type="button"
                          onClick={() => onOpenDoc(item.docId!)}
                          className="text-[var(--silo-accent)] font-semibold hover:underline cursor-pointer"
                        >
                          Open
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
};
