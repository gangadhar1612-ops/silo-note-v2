import React, { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  FilePlus2,
  Folder,
  Hourglass,
  Lock,
  Network,
  Pin,
  Star,
} from 'lucide-react';
import { DOC_TEMPLATES, type DocTemplate } from '../editor/core/templates';
import { useWorkspaceStore } from '../state/useStores';
import {
  db,
  type FolderRecord,
  type JournalEntryRecord,
  type StoredDocumentRecord,
  type TimeCapsuleRecord,
  type WritingActivityRecord,
} from '../storage/db';

interface HomeViewProps {
  documents: StoredDocumentRecord[];
  folders: FolderRecord[];
  onSelectDoc: (id: string) => void;
  onCreateDoc: (template: DocTemplate, folderId?: string | null) => void;
}

const DAILY_PROMPTS = [
  'What single moment today would you like your future self to remember?',
  'What is quietly taking up the most space in your thoughts right now?',
  'Name one small kindness you noticed or offered today.',
  'If you could pause time for an hour tonight, how would you spend it?',
  'What did you learn recently that changed how you look at something familiar?',
];

export const HomeView: React.FC<HomeViewProps> = ({
  documents,
  folders,
  onSelectDoc,
  onCreateDoc,
}) => {
  const { setActiveView, setSelectedFolderId } = useWorkspaceStore();

  const journalEntries = useLiveQuery(
    () => db.journalEntries.filter((j) => !j.deletedAt).toArray(),
    [],
    [] as JournalEntryRecord[],
  );
  const capsules = useLiveQuery(
    () => db.timeCapsules.filter((c) => !c.deletedAt).toArray(),
    [],
    [] as TimeCapsuleRecord[],
  );
  const activity = useLiveQuery(
    () => db.writingActivity.toArray(),
    [],
    [] as WritingActivityRecord[],
  );

  const todayStr = new Date().toISOString().slice(0, 10);
  const dayOfYear = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86_400_000);
  const prompt = DAILY_PROMPTS[dayOfYear % DAILY_PROMPTS.length];

  const activeDocs = useMemo(
    () =>
      documents
        .filter((d) => !d.deletedAt && !d.archivedAt)
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [documents],
  );

  const pinnedNotebooks = useMemo(
    () => folders.filter((f) => !f.deletedAt && f.pinned),
    [folders],
  );

  const readyCapsules = useMemo(
    () =>
      capsules.filter(
        (c) => (c.state === 'sealed' || c.state === 'waiting') && c.openAt <= Date.now(),
      ),
    [capsules],
  );

  const upcomingCapsules = useMemo(
    () =>
      capsules
        .filter((c) => (c.state === 'sealed' || c.state === 'waiting') && c.openAt > Date.now())
        .sort((a, b) => a.openAt - b.openAt)
        .slice(0, 3),
    [capsules],
  );

  const todayWords = useMemo(
    () => activity.find((a) => a.date === todayStr)?.wordsWritten ?? 0,
    [activity, todayStr],
  );

  const todayJournals = useMemo(
    () => journalEntries.filter((j) => j.date === todayStr),
    [journalEntries, todayStr],
  );

  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  })();

  return (
    <main className="flex-1 overflow-y-auto bg-[var(--silo-bg)] px-6 py-8 md:px-12 md:py-12">
      <div className="mx-auto max-w-4xl space-y-10">
        {/* Quiet Editorial Header */}
        <header className="space-y-2 border-b border-[var(--silo-border)] pb-6">
          <div className="text-xs font-mono uppercase tracking-[0.12em] text-[var(--silo-muted)]">
            {new Date().toLocaleDateString([], {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
              year: 'numeric',
            })}
          </div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-[var(--silo-ink)]">
            {greeting}. Your world, your words.
          </h1>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--silo-muted)] pt-1 font-mono tabular-nums">
            <span>{activeDocs.length} documents</span>
            <span aria-hidden="true">·</span>
            <span>{todayWords} words today</span>
            <span aria-hidden="true">·</span>
            <span>{journalEntries.length} journal entries</span>
            <span aria-hidden="true">·</span>
            <span>{capsules.length} time capsules</span>
          </div>
        </header>

        {/* Quick Sanctuary Actions */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[var(--silo-accent)]">
                <CalendarDays className="w-3.5 h-3.5" />
                <span>Today's Journal</span>
              </div>
              <p className="text-sm font-medium text-[var(--silo-ink)] leading-relaxed">
                "{prompt}"
              </p>
              <p className="text-xs text-[var(--silo-muted)]">
                {todayJournals.length > 0
                  ? `${todayJournals.length} entry written today.`
                  : 'No entry yet for today.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveView('journal')}
              className="w-fit inline-flex items-center gap-1.5 silo-accent-bg px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              <span>{todayJournals.length > 0 ? 'Open Daily Journal' : "Write Today's Entry"}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="text-xs font-mono uppercase tracking-wider text-[var(--silo-muted)]">
                Start Writing
              </div>
              <p className="text-xs text-[var(--silo-muted)] leading-relaxed">
                Open a blank page, pick a structured template, or explore your connected notes in
                the Private Universe graph.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveView('editor');
                  onCreateDoc(DOC_TEMPLATES[0], null);
                }}
                className="inline-flex items-center gap-1.5 bg-neutral-950 dark:bg-white px-3.5 py-2 text-xs font-semibold text-white dark:text-neutral-950 cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>New Document</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveView('graph')}
                className="inline-flex items-center gap-1.5 border border-[var(--silo-border)] px-3 py-2 text-xs font-medium text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <Network className="w-3.5 h-3.5" />
                <span>Private Universe</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveView('capsules')}
                className="inline-flex items-center gap-1.5 border border-[var(--silo-border)] px-3 py-2 text-xs font-medium text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <Hourglass className="w-3.5 h-3.5" />
                <span>Time Capsules</span>
              </button>
            </div>
          </div>
        </section>

        {/* Ready Time Capsules Banner */}
        {readyCapsules.length > 0 && (
          <section className="border border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <Hourglass className="w-4 h-4 text-[var(--silo-accent)] shrink-0" />
              <div>
                <span className="font-semibold text-[var(--silo-ink)]">
                  {readyCapsules.length} Time Capsule(s) ready to open
                </span>
                <span className="text-[var(--silo-muted)] ml-2">
                  A message from your past self has reached its opening date.
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveView('capsules')}
              className="silo-accent-bg px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              Open Capsules
            </button>
          </section>
        )}

        {/* Recent Documents */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-mono uppercase tracking-wider text-[var(--silo-muted)]">
              Recent Writing
            </h2>
            <button
              type="button"
              onClick={() => setActiveView('editor')}
              className="text-xs text-[var(--silo-accent)] hover:underline cursor-pointer"
            >
              Open Editor
            </button>
          </div>
          {activeDocs.length === 0 ? (
            <div className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-6 text-center text-xs text-[var(--silo-muted)]">
              Your sanctuary is quiet and ready. Create your first note to begin.
            </div>
          ) : (
            <div className="divide-y divide-[var(--silo-border)] border border-[var(--silo-border)] bg-[var(--silo-surface)]">
              {activeDocs.slice(0, 6).map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => {
                    setActiveView('editor');
                    onSelectDoc(doc.id);
                  }}
                  className="w-full flex items-center justify-between gap-4 px-4 py-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-900/60 transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    <BookOpen className="w-4 h-4 text-[var(--silo-muted)] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--silo-ink)] truncate">
                        {doc.title || 'Untitled Document'}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--silo-muted)] font-mono tabular-nums">
                        {new Date(doc.updatedAt).toLocaleDateString()} · {doc.wordCount} words
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {doc.starred && <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />}
                    {doc.encrypted && <Lock className="w-3.5 h-3.5 text-emerald-600" />}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Pinned Notebooks + Upcoming Capsules */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="space-y-3">
            <h2 className="text-xs font-mono uppercase tracking-wider text-[var(--silo-muted)]">
              Pinned Notebooks
            </h2>
            {pinnedNotebooks.length === 0 ? (
              <div className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-4 text-xs text-[var(--silo-muted)]">
                Pin notebooks in the sidebar to keep your favorite spaces close.
              </div>
            ) : (
              <div className="space-y-2">
                {pinnedNotebooks.map((nb) => (
                  <button
                    key={nb.id}
                    type="button"
                    onClick={() => {
                      setSelectedFolderId(nb.id);
                      setActiveView('editor');
                    }}
                    className="w-full flex items-center justify-between border border-[var(--silo-border)] bg-[var(--silo-surface)] px-4 py-2.5 text-xs hover:border-[var(--silo-accent)] cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 font-semibold text-[var(--silo-ink)]">
                      {nb.isVault ? (
                        <Lock className="w-3.5 h-3.5 text-amber-600" />
                      ) : (
                        <Folder className="w-3.5 h-3.5" style={{ color: nb.color || 'var(--silo-accent)' }} />
                      )}
                      <span>{nb.name}</span>
                    </span>
                    <Pin className="w-3 h-3 text-[var(--silo-muted)]" />
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-xs font-mono uppercase tracking-wider text-[var(--silo-muted)]">
              Waiting Time Capsules
            </h2>
            {upcomingCapsules.length === 0 ? (
              <div className="border border-[var(--silo-border)] bg-[var(--silo-surface)] p-4 text-xs text-[var(--silo-muted)]">
                No sealed capsules waiting. Seal a letter to your future self anytime.
              </div>
            ) : (
              <div className="space-y-2">
                {upcomingCapsules.map((cap) => {
                  const daysLeft = Math.max(
                    1,
                    Math.ceil((cap.openAt - Date.now()) / (1000 * 60 * 60 * 24)),
                  );
                  return (
                    <button
                      key={cap.id}
                      type="button"
                      onClick={() => setActiveView('capsules')}
                      className="w-full flex items-center justify-between border border-[var(--silo-border)] bg-[var(--silo-surface)] px-4 py-2.5 text-xs hover:border-[var(--silo-accent)] cursor-pointer"
                    >
                      <span className="font-semibold text-[var(--silo-ink)] truncate">
                        {cap.title}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--silo-muted)] shrink-0 ml-2">
                        {daysLeft}d left
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
};
