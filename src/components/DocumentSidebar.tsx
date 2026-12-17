import React, { useMemo, useState } from 'react';
import type { Editor } from '@tiptap/core';
import {
  AlertTriangle,
  Archive,
  BarChart3,
  BookOpen,
  CalendarDays,
  Copy,
  FilePlus2,
  FileText,
  Filter,
  Folder,
  FolderPlus,
  HardDrive,
  Home,
  Hourglass,
  Link2,
  ListTree,
  Lock,
  Network,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { DOC_TEMPLATES, type DocTemplate } from '../editor/core/templates';
import { computeBacklinks } from '../editor/links/linkUtils';
import {
  db,
  type CustomTemplateRecord,
  type FolderRecord,
  type StoredDocumentRecord,
  type TagRecord,
} from '../storage/db';
import { FOLDER_COLORS } from '../storage/tags';
import { useVaultStore, useWorkspaceStore } from '../state/useStores';

interface DocumentSidebarProps {
  editor: Editor | null;
  documents: StoredDocumentRecord[];
  folders: FolderRecord[];
  onSelectDoc: (id: string) => void;
  onCreateDoc: (template: DocTemplate, folderId?: string | null) => void;
  onRenameDoc: (id: string, title: string) => void;
  onDuplicateDoc: (id: string) => void;
  onToggleStarDoc: (id: string) => void;
  onArchiveDoc?: (id: string, archived: boolean) => void;
  onDeleteDoc: (id: string) => void;
  onRestoreDoc: (id: string) => void;
  onPermanentDeleteDoc: (id: string) => void;
  onMoveDocToFolder: (docId: string, folderId: string | null) => void;
  onCreateFolder: (name: string, parentId?: string | null, color?: string) => void;
  onRenameFolder: (id: string, name: string) => void;
  onUpdateFolderMeta?: (
    id: string,
    patch: { color?: string; pinned?: boolean; coverPattern?: string },
  ) => void;
  onDeleteFolder: (id: string) => void;
  onOpenPrivateVaultModal?: (folder?: FolderRecord) => void;
  onOpenSecurityModel: () => void;
  onOpenBackup: () => void;
}

export const DocumentSidebar: React.FC<DocumentSidebarProps> = ({
  editor,
  documents,
  folders,
  onSelectDoc,
  onCreateDoc,
  onRenameDoc,
  onDuplicateDoc,
  onToggleStarDoc,
  onArchiveDoc,
  onDeleteDoc,
  onRestoreDoc,
  onPermanentDeleteDoc,
  onMoveDocToFolder,
  onCreateFolder,
  onRenameFolder,
  onUpdateFolderMeta,
  onDeleteFolder,
  onOpenPrivateVaultModal,
  onOpenSecurityModel,
  onOpenBackup,
}) => {
  const {
    activeView,
    setActiveView,
    activeDocId,
    activeFolderFilter,
    setActiveFolderFilter,
    selectedFolderId,
    setSelectedFolderId,
    selectedTagFilter,
    setSelectedTagFilter,
    sidebarTab,
    setSidebarTab,
    sidebarOpen,
    setSidebarOpen,
    zenMode,
    outlineHeadings,
    storageInfo,
    unlockedTextIndex,
  } = useWorkspaceStore();
  const { vaultEnabled, unlocked, unlockedVaultIds } = useVaultStore();

  const tags = useLiveQuery(
    () => db.tags.filter((t) => !t.deletedAt).toArray(),
    [],
    [] as TagRecord[],
  );
  const customTemplates = useLiveQuery(
    () => db.templates.toArray(),
    [],
    [] as CustomTemplateRecord[],
  );

  const [search, setSearch] = useState('');
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [dateRangeFilter, setDateRangeFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderParentId, setNewFolderParentId] = useState<string | null>(null);
  const [newFolderColor, setNewFolderColor] = useState(FOLDER_COLORS[0]);
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameFolderName, setRenameFolderName] = useState('');

  const allTemplates = useMemo<DocTemplate[]>(() => {
    const custom: DocTemplate[] = customTemplates.map((ct) => ({
      id: ct.id,
      label: `${ct.label} (Custom)`,
      title: ct.title,
      category: ct.category,
      content: ct.content,
    }));
    return [...DOC_TEMPLATES, ...custom];
  }, [customTemplates]);

  const activeFolders = useMemo(
    () =>
      folders
        .filter((f) => !f.deletedAt)
        .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || a.name.localeCompare(b.name)),
    [folders],
  );

  const rootFolders = useMemo(
    () => activeFolders.filter((f) => !f.parentId),
    [activeFolders],
  );

  const childFoldersByParent = useMemo(() => {
    const map = new Map<string, FolderRecord[]>();
    for (const f of activeFolders) {
      if (f.parentId) {
        const list = map.get(f.parentId) ?? [];
        list.push(f);
        map.set(f.parentId, list);
      }
    }
    return map;
  }, [activeFolders]);

  const trashCount = useMemo(
    () => documents.filter((d) => Boolean(d.deletedAt)).length,
    [documents],
  );
  const archiveCount = useMemo(
    () => documents.filter((d) => !d.deletedAt && Boolean(d.archivedAt)).length,
    [documents],
  );
  const starredCount = useMemo(
    () => documents.filter((d) => !d.deletedAt && !d.archivedAt && Boolean(d.starred)).length,
    [documents],
  );
  const activeDocCount = useMemo(
    () => documents.filter((d) => !d.deletedAt && !d.archivedAt).length,
    [documents],
  );

  const activeDoc = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? null,
    [documents, activeDocId],
  );

  const activeDocBacklinks = useMemo(
    () =>
      activeDoc
        ? computeBacklinks(activeDoc.title, activeDoc.id, documents, unlockedTextIndex)
        : [],
    [activeDoc, documents, unlockedTextIndex],
  );

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = Date.now();
    const scoped = documents.filter((doc) => {
      if (activeFolderFilter === 'trash') {
        return Boolean(doc.deletedAt);
      }
      if (doc.deletedAt) return false;

      if (activeFolderFilter === 'archive') {
        return Boolean(doc.archivedAt);
      }
      if (doc.archivedAt && !q) return false;

      if (activeFolderFilter === 'starred') {
        if (!doc.starred) return false;
      } else if (activeFolderFilter === 'tag' && selectedTagFilter) {
        if (!(doc.tags ?? []).includes(selectedTagFilter)) return false;
      } else if (selectedFolderId) {
        if ((doc.folderId ?? null) !== selectedFolderId) return false;
      }

      if (typeFilter !== 'all' && (doc.docType ?? 'note') !== typeFilter) return false;

      if (dateRangeFilter === 'today') {
        if (now - doc.updatedAt > 24 * 60 * 60 * 1000) return false;
      } else if (dateRangeFilter === 'week') {
        if (now - doc.updatedAt > 7 * 24 * 60 * 60 * 1000) return false;
      } else if (dateRangeFilter === 'month') {
        if (now - doc.updatedAt > 30 * 24 * 60 * 60 * 1000) return false;
      }

      return true;
    });

    const sorted = [...scoped].sort((a, b) => b.updatedAt - a.updatedAt);
    if (!q) return sorted;

    return sorted.filter((doc) => {
      if (doc.title.toLowerCase().includes(q)) return true;
      if ((doc.tags ?? []).some((t) => t.toLowerCase().includes(q))) return true;
      const folderName = activeFolders.find((f) => f.id === doc.folderId)?.name ?? '';
      if (folderName.toLowerCase().includes(q)) return true;
      const body = unlockedTextIndex[doc.id];
      return body ? body.toLowerCase().includes(q) : false;
    });
  }, [
    documents,
    search,
    unlockedTextIndex,
    activeFolderFilter,
    selectedFolderId,
    selectedTagFilter,
    typeFilter,
    dateRangeFilter,
    activeFolders,
  ]);

  if (!sidebarOpen || zenMode) return null;

  const formatDate = (ts: number) => {
    const d = new Date(ts);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  };

  const submitNewFolder = () => {
    const clean = newFolderName.trim();
    if (clean) {
      onCreateFolder(clean, newFolderParentId, newFolderColor);
    }
    setNewFolderName('');
    setNewFolderParentId(null);
    setCreatingFolder(false);
  };

  const handleSelectOutlineHeading = (pos: number) => {
    if (!editor) return;
    setActiveView('editor');
    editor.chain().focus().setTextSelection(pos + 1).scrollIntoView().run();
    if (window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  };

  const navToView = (view: typeof activeView) => {
    setActiveView(view);
    if (window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  };

  const renderFolderRow = (folder: FolderRecord, depth = 0) => {
    const count = documents.filter((d) => !d.deletedAt && !d.archivedAt && d.folderId === folder.id).length;
    const isRenamingF = renamingFolderId === folder.id;
    const isSelected = activeView === 'editor' && selectedFolderId === folder.id;
    const isLockedVault = Boolean(folder.isVault && !unlockedVaultIds.includes(folder.id));
    const children = childFoldersByParent.get(folder.id) ?? [];

    return (
      <div key={folder.id}>
        <div
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
          className={`group flex items-center justify-between border pr-2 py-1 text-xs transition-colors ${
            isSelected
              ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] text-[var(--silo-ink)] font-semibold'
              : 'border-transparent text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-900'
          }`}
        >
          {isRenamingF ? (
            <input
              type="text"
              value={renameFolderName}
              autoFocus
              onChange={(e) => setRenameFolderName(e.target.value)}
              onBlur={() => {
                if (renameFolderName.trim()) {
                  onRenameFolder(folder.id, renameFolderName.trim());
                }
                setRenamingFolderId(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (renameFolderName.trim()) {
                    onRenameFolder(folder.id, renameFolderName.trim());
                  }
                  setRenamingFolderId(null);
                }
                if (e.key === 'Escape') setRenamingFolderId(null);
              }}
              className="flex-1 min-w-0 border border-[var(--silo-accent)] bg-white dark:bg-neutral-900 px-1.5 py-0.5 text-xs focus:outline-none"
            />
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  if (folder.isVault && isLockedVault && onOpenPrivateVaultModal) {
                    onOpenPrivateVaultModal(folder);
                    return;
                  }
                  setActiveView('editor');
                  setActiveFolderFilter('all');
                  setSelectedTagFilter(null);
                  setSelectedFolderId(selectedFolderId === folder.id ? null : folder.id);
                }}
                className="flex-1 min-w-0 flex items-center gap-1.5 text-left py-0.5 cursor-pointer"
              >
                {folder.isVault ? (
                  <Lock
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isLockedVault ? 'text-amber-600' : 'text-emerald-600'
                    }`}
                  />
                ) : (
                  <Folder
                    className="w-3.5 h-3.5 shrink-0"
                    style={{ color: folder.color || 'var(--silo-accent)' }}
                  />
                )}
                <span className="truncate">{folder.name}</span>
                {folder.pinned && <Pin className="w-2.5 h-2.5 shrink-0 opacity-60" />}
              </button>
              <div className="flex items-center gap-1 shrink-0">
                <span className="font-mono tabular-nums text-[11px] text-[var(--silo-muted)] group-hover:hidden">
                  {count}
                </span>
                <div className="hidden group-hover:flex items-center gap-0.5">
                  {onUpdateFolderMeta && (
                    <button
                      type="button"
                      onClick={() => onUpdateFolderMeta(folder.id, { pinned: !folder.pinned })}
                      className="p-0.5 text-neutral-500 hover:text-[var(--silo-accent)] cursor-pointer"
                      title={folder.pinned ? 'Unpin notebook' : 'Pin notebook'}
                    >
                      <Pin className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setNewFolderParentId(folder.id);
                      setCreatingFolder(true);
                    }}
                    className="p-0.5 text-neutral-500 hover:text-neutral-950 dark:hover:text-white cursor-pointer"
                    title="New sub-notebook"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRenamingFolderId(folder.id);
                      setRenameFolderName(folder.name);
                    }}
                    className="px-1 py-0.5 text-[10px] text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteFolder(folder.id);
                      if (selectedFolderId === folder.id) {
                        setSelectedFolderId(null);
                      }
                    }}
                    className="p-0.5 text-neutral-400 hover:text-rose-600 cursor-pointer"
                    aria-label="Delete notebook"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
        {children.map((child) => renderFolderRow(child, depth + 1))}
      </div>
    );
  };

  return (
    <>
      <div
        className="fixed inset-0 z-30 bg-neutral-950/45 lg:hidden"
        onClick={() => setSidebarOpen(false)}
        aria-hidden="true"
      />

      <aside className="fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-[var(--silo-border)] bg-[var(--silo-surface)] lg:static lg:z-auto shrink-0">
        {/* Sanctuary Navigation Strip */}
        <div className="border-b border-[var(--silo-border)] px-2.5 py-2 space-y-1">
          <div className="flex items-center justify-between px-1 pb-1">
            <span className="text-xs font-bold tracking-tight text-[var(--silo-ink)]">
              SILO-BOOK
            </span>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="lg:hidden p-1 text-[var(--silo-muted)] hover:text-[var(--silo-ink)] cursor-pointer"
              aria-label="Close sidebar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1 text-xs">
            <button
              type="button"
              onClick={() => navToView('home')}
              className={`flex items-center gap-1.5 px-2 py-1.5 border transition-colors cursor-pointer ${
                activeView === 'home'
                  ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] font-semibold text-[var(--silo-ink)]'
                  : 'border-transparent text-[var(--silo-muted)] hover:text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-900'
              }`}
            >
              <Home className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Home</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveView('editor');
                setActiveFolderFilter('all');
                setSelectedFolderId(null);
                setSelectedTagFilter(null);
              }}
              className={`flex items-center gap-1.5 px-2 py-1.5 border transition-colors cursor-pointer ${
                activeView === 'editor' && activeFolderFilter === 'all' && !selectedFolderId
                  ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] font-semibold text-[var(--silo-ink)]'
                  : 'border-transparent text-[var(--silo-muted)] hover:text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-900'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">My Notebooks</span>
            </button>
            <button
              type="button"
              onClick={() => navToView('journal')}
              className={`flex items-center gap-1.5 px-2 py-1.5 border transition-colors cursor-pointer ${
                activeView === 'journal' || activeView === 'timeline'
                  ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] font-semibold text-[var(--silo-ink)]'
                  : 'border-transparent text-[var(--silo-muted)] hover:text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-900'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Daily Journal</span>
            </button>
            <button
              type="button"
              onClick={() => navToView('capsules')}
              className={`flex items-center gap-1.5 px-2 py-1.5 border transition-colors cursor-pointer ${
                activeView === 'capsules'
                  ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] font-semibold text-[var(--silo-ink)]'
                  : 'border-transparent text-[var(--silo-muted)] hover:text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-900'
              }`}
            >
              <Hourglass className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Time Capsules</span>
            </button>
            <button
              type="button"
              onClick={() => navToView('graph')}
              className={`flex items-center gap-1.5 px-2 py-1.5 border transition-colors cursor-pointer ${
                activeView === 'graph'
                  ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] font-semibold text-[var(--silo-ink)]'
                  : 'border-transparent text-[var(--silo-muted)] hover:text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-900'
              }`}
            >
              <Network className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Knowledge Graph</span>
            </button>
            <button
              type="button"
              onClick={() => navToView('stats')}
              className={`flex items-center gap-1.5 px-2 py-1.5 border transition-colors cursor-pointer ${
                activeView === 'stats'
                  ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] font-semibold text-[var(--silo-ink)]'
                  : 'border-transparent text-[var(--silo-muted)] hover:text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-900'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Writing Stats</span>
            </button>
          </div>
        </div>

        {/* Sub-Tabs: Documents | Outline | Links */}
        <div className="flex items-center border-b border-[var(--silo-border)] px-2 pt-1">
          {(
            [
              { id: 'docs', label: 'Notes', icon: FileText },
              { id: 'outline', label: 'Outline', icon: ListTree },
              { id: 'links', label: `Links (${activeDocBacklinks.length})`, icon: Link2 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSidebarTab(tab.id)}
                className={`flex-1 inline-flex items-center justify-center gap-1 border-b-2 px-1.5 py-2 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  sidebarTab === tab.id
                    ? 'border-[var(--silo-accent)] text-[var(--silo-ink)]'
                    : 'border-transparent text-[var(--silo-muted)] hover:text-[var(--silo-ink)]'
                }`}
              >
                <Icon className="w-3 h-3" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {sidebarTab === 'outline' ? (
          <div className="flex-1 overflow-y-auto p-3">
            {outlineHeadings.length === 0 ? (
              <div className="py-10 px-3 text-center text-xs text-[var(--silo-muted)] leading-relaxed">
                Headings (H1–H6) you add in this document appear here for quick jumping.
              </div>
            ) : (
              <nav aria-label="Document outline" className="space-y-1">
                {outlineHeadings.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => handleSelectOutlineHeading(h.pos)}
                    style={{ paddingLeft: `${(h.level - 1) * 10 + 8}px` }}
                    className="w-full flex items-center gap-2 py-1.5 pr-2 text-left text-xs text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer"
                  >
                    <span className="font-mono text-[10px] text-[var(--silo-muted)] shrink-0">
                      H{h.level}
                    </span>
                    <span className={`truncate ${h.level === 1 ? 'font-semibold' : 'font-normal'}`}>
                      {h.text}
                    </span>
                  </button>
                ))}
              </nav>
            )}
          </div>
        ) : sidebarTab === 'links' ? (
          <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--silo-muted)] mb-1.5">
                Outgoing [[Links]]
              </div>
              {(activeDoc?.internalLinks ?? []).length === 0 ? (
                <p className="text-[11px] text-[var(--silo-muted)]">
                  Type <code className="font-mono">[[</code> in your note to link to another document.
                </p>
              ) : (
                <div className="space-y-1">
                  {(activeDoc?.internalLinks ?? []).map((target) => {
                    const matched = documents.find(
                      (d) => !d.deletedAt && d.title.trim().toLowerCase() === target.trim().toLowerCase(),
                    );
                    return (
                      <button
                        key={target}
                        type="button"
                        onClick={() => {
                          if (matched) {
                            setActiveView('editor');
                            onSelectDoc(matched.id);
                          }
                        }}
                        className="w-full flex items-center justify-between px-2 py-1.5 border border-[var(--silo-border)] text-left hover:border-[var(--silo-accent)] cursor-pointer"
                      >
                        <span className="truncate font-medium">[[{target}]]</span>
                        <span className="text-[10px] text-[var(--silo-muted)]">
                          {matched ? 'Open' : 'Uncreated'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--silo-muted)] mb-1.5">
                Incoming Backlinks ({activeDocBacklinks.length})
              </div>
              {activeDocBacklinks.length === 0 ? (
                <p className="text-[11px] text-[var(--silo-muted)]">
                  No other notes link to this document yet.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {activeDocBacklinks.map((bl) => (
                    <button
                      key={bl.docId}
                      type="button"
                      onClick={() => {
                        setActiveView('editor');
                        onSelectDoc(bl.docId);
                      }}
                      className="w-full text-left border border-[var(--silo-border)] p-2 hover:border-[var(--silo-accent)] cursor-pointer"
                    >
                      <div className="font-semibold truncate">{bl.title}</div>
                      {bl.snippet && (
                        <div className="mt-0.5 text-[11px] text-[var(--silo-muted)] line-clamp-2">
                          {bl.snippet}
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Top Create + Search + Filters */}
            <div className="p-2.5 border-b border-[var(--silo-border)] space-y-2">
              <div className="relative">
                <div className="flex border border-neutral-950 dark:border-white">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('editor');
                      onCreateDoc(allTemplates[0], selectedFolderId);
                    }}
                    disabled={vaultEnabled && !unlocked}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 bg-neutral-950 dark:bg-white px-3 py-1.5 text-xs font-semibold text-white dark:text-neutral-950 hover:opacity-90 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New Document
                  </button>
                  <button
                    type="button"
                    onClick={() => setTemplatesOpen((v) => !v)}
                    disabled={vaultEnabled && !unlocked}
                    aria-label="Create from template"
                    title="Writing Templates"
                    className="border-l border-neutral-700 dark:border-neutral-300 bg-neutral-950 dark:bg-white px-2.5 py-1.5 text-xs font-semibold text-white dark:text-neutral-950 hover:opacity-90 disabled:opacity-45 cursor-pointer"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {templatesOpen && (
                  <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-72 overflow-y-auto border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] py-1 shadow-md">
                    {allTemplates.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => {
                          setActiveView('editor');
                          onCreateDoc(tpl, selectedFolderId);
                          setTemplatesOpen(false);
                        }}
                        className="w-full flex items-center justify-between px-3 py-1.5 text-left text-xs text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                      >
                        <span className="truncate">{tpl.label}</span>
                        {tpl.category && (
                          <span className="text-[10px] text-neutral-400 ml-2 shrink-0">
                            {tpl.category}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search notes, tags, notebooks..."
                    aria-label="Search documents"
                    className="w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 pl-8 pr-2.5 py-1.5 text-xs text-[var(--silo-ink)] placeholder:text-neutral-400 focus:border-[var(--silo-accent)] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setFilterDrawerOpen((v) => !v)}
                  className={`p-1.5 border cursor-pointer ${
                    filterDrawerOpen || dateRangeFilter !== 'all' || typeFilter !== 'all'
                      ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] text-[var(--silo-accent)]'
                      : 'border-[var(--silo-border)] text-[var(--silo-muted)] hover:text-[var(--silo-ink)]'
                  }`}
                  title="Filter by date or type"
                  aria-label="Filter search"
                >
                  <Filter className="w-3.5 h-3.5" />
                </button>
              </div>

              {filterDrawerOpen && (
                <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
                  <select
                    value={dateRangeFilter}
                    onChange={(e) => setDateRangeFilter(e.target.value as typeof dateRangeFilter)}
                    aria-label="Filter by date"
                    className="border border-[var(--silo-border)] bg-white dark:bg-neutral-900 px-1.5 py-1 text-[var(--silo-ink)]"
                  >
                    <option value="all">Any date</option>
                    <option value="today">Last 24h</option>
                    <option value="week">Last 7 days</option>
                    <option value="month">Last 30 days</option>
                  </select>
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value)}
                    aria-label="Filter by document type"
                    className="border border-[var(--silo-border)] bg-white dark:bg-neutral-900 px-1.5 py-1 text-[var(--silo-ink)]"
                  >
                    <option value="all">All types</option>
                    <option value="note">Notes</option>
                    <option value="journal">Journal</option>
                    <option value="letter">Letters</option>
                    <option value="milestone">Milestones</option>
                  </select>
                </div>
              )}
            </div>

            {/* Quick Views + Notebooks + Tags */}
            <div className="border-b border-[var(--silo-border)] px-2 py-2 space-y-1 max-h-60 overflow-y-auto">
              <div className="grid grid-cols-2 gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setActiveView('editor');
                    setActiveFolderFilter('all');
                    setSelectedFolderId(null);
                    setSelectedTagFilter(null);
                  }}
                  className={`flex items-center justify-between border px-2 py-1 cursor-pointer ${
                    activeFolderFilter === 'all' && !selectedFolderId
                      ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] font-semibold'
                      : 'border-transparent hover:bg-neutral-100 dark:hover:bg-neutral-900'
                  }`}
                >
                  <span>All Notes</span>
                  <span className="font-mono tabular-nums opacity-70">{activeDocCount}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveView('editor');
                    setActiveFolderFilter('starred');
                    setSelectedFolderId(null);
                    setSelectedTagFilter(null);
                  }}
                  className={`flex items-center justify-between border px-2 py-1 cursor-pointer ${
                    activeFolderFilter === 'starred'
                      ? 'border-amber-500/50 bg-amber-50/80 dark:bg-amber-950/40 font-semibold'
                      : 'border-transparent hover:bg-neutral-100 dark:hover:bg-neutral-900'
                  }`}
                >
                  <span className="inline-flex items-center gap-1">
                    <Star className="w-3 h-3 text-amber-500" />
                    Favorites
                  </span>
                  <span className="font-mono tabular-nums opacity-70">{starredCount}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveView('editor');
                    setActiveFolderFilter('archive');
                    setSelectedFolderId(null);
                    setSelectedTagFilter(null);
                  }}
                  className={`flex items-center justify-between border px-2 py-1 cursor-pointer ${
                    activeFolderFilter === 'archive'
                      ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] font-semibold'
                      : 'border-transparent hover:bg-neutral-100 dark:hover:bg-neutral-900'
                  }`}
                >
                  <span className="inline-flex items-center gap-1">
                    <Archive className="w-3 h-3" />
                    Archive
                  </span>
                  <span className="font-mono tabular-nums opacity-70">{archiveCount}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveView('editor');
                    setActiveFolderFilter('trash');
                    setSelectedFolderId(null);
                    setSelectedTagFilter(null);
                  }}
                  className={`flex items-center justify-between border px-2 py-1 cursor-pointer ${
                    activeFolderFilter === 'trash'
                      ? 'border-rose-700/40 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-semibold'
                      : 'border-transparent hover:bg-neutral-100 dark:hover:bg-neutral-900'
                  }`}
                >
                  <span className="inline-flex items-center gap-1">
                    <Trash2 className="w-3 h-3" />
                    Trash
                  </span>
                  <span className="font-mono tabular-nums opacity-70">{trashCount}</span>
                </button>
              </div>

              <div className="flex items-center justify-between px-1 pt-1.5 text-[10px] font-mono uppercase tracking-wider text-[var(--silo-muted)]">
                <span>Notebooks</span>
                <div className="flex items-center gap-1">
                  {onOpenPrivateVaultModal && (
                    <button
                      type="button"
                      onClick={() => onOpenPrivateVaultModal()}
                      className="p-0.5 hover:text-[var(--silo-accent)] cursor-pointer"
                      title="New Private Vault Notebook"
                    >
                      <Lock className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setNewFolderParentId(null);
                      setCreatingFolder((v) => !v);
                    }}
                    className="p-0.5 hover:text-[var(--silo-ink)] cursor-pointer"
                    title="New notebook"
                    aria-label="New folder"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {creatingFolder && (
                <div className="space-y-1.5 px-1 py-1 border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900/50">
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={newFolderName}
                      autoFocus
                      onChange={(e) => setNewFolderName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') submitNewFolder();
                        if (e.key === 'Escape') {
                          setCreatingFolder(false);
                          setNewFolderName('');
                        }
                      }}
                      placeholder={newFolderParentId ? 'Sub-notebook name...' : 'Notebook name...'}
                      className="flex-1 min-w-0 border border-[var(--silo-accent)] bg-white dark:bg-neutral-900 px-2 py-1 text-xs text-[var(--silo-ink)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={submitNewFolder}
                      className="silo-accent-bg px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    {FOLDER_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewFolderColor(c)}
                        className={`h-3.5 w-3.5 border cursor-pointer ${
                          newFolderColor === c ? 'border-neutral-950 dark:border-white scale-110' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: c }}
                        aria-label={`Color ${c}`}
                      />
                    ))}
                  </div>
                </div>
              )}

              {rootFolders.map((folder) => renderFolderRow(folder, 0))}

              {tags.length > 0 && (
                <div className="pt-1.5">
                  <div className="px-1 text-[10px] font-mono uppercase tracking-wider text-[var(--silo-muted)] mb-1">
                    Tags
                  </div>
                  <div className="flex flex-wrap gap-1 px-1">
                    {tags.map((t) => {
                      const active = activeFolderFilter === 'tag' && selectedTagFilter === t.name;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setActiveView('editor');
                            if (active) {
                              setActiveFolderFilter('all');
                              setSelectedTagFilter(null);
                            } else {
                              setActiveFolderFilter('tag');
                              setSelectedTagFilter(t.name);
                              setSelectedFolderId(null);
                            }
                          }}
                          className={`inline-flex items-center gap-1 border px-1.5 py-0.5 text-[11px] cursor-pointer ${
                            active
                              ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] font-semibold'
                              : 'border-[var(--silo-border)] text-[var(--silo-muted)] hover:text-[var(--silo-ink)]'
                          }`}
                        >
                          <Tag className="w-2.5 h-2.5" style={{ color: t.color }} />
                          <span>{t.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {activeFolderFilter === 'trash' && (
              <div className="border-b border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-[11px] text-[var(--silo-muted)]">
                Items in Trash are permanently removed after 7 days.
              </div>
            )}

            {/* Document List */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {filteredDocs.length === 0 ? (
                <div className="px-3 py-8 text-center text-xs text-[var(--silo-muted)]">
                  {search
                    ? 'No matching documents found.'
                    : activeFolderFilter === 'trash'
                      ? 'Trash is empty.'
                      : activeFolderFilter === 'archive'
                        ? 'Archive is empty.'
                        : activeFolderFilter === 'starred'
                          ? 'No favorite documents yet.'
                          : 'No documents in this view.'}
                </div>
              ) : (
                filteredDocs.map((doc) => {
                  const isActive = doc.id === activeDocId && activeView === 'editor';
                  const isRenaming = renamingId === doc.id;
                  const isTrashed = Boolean(doc.deletedAt);

                  return (
                    <div
                      key={doc.id}
                      className={`group border px-2.5 py-2 transition-colors ${
                        isActive
                          ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)] text-[var(--silo-ink)]'
                          : 'border-transparent text-[var(--silo-ink)] hover:bg-neutral-100/70 dark:hover:bg-neutral-900/70'
                      }`}
                    >
                      {isRenaming ? (
                        <input
                          type="text"
                          value={renameText}
                          autoFocus
                          onChange={(e) => setRenameText(e.target.value)}
                          onBlur={() => {
                            if (renameText.trim()) onRenameDoc(doc.id, renameText.trim());
                            setRenamingId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              if (renameText.trim()) onRenameDoc(doc.id, renameText.trim());
                              setRenamingId(null);
                            }
                            if (e.key === 'Escape') setRenamingId(null);
                          }}
                          className="w-full border border-[var(--silo-accent)] bg-white dark:bg-neutral-950 px-1.5 py-0.5 text-xs font-medium focus:outline-none"
                        />
                      ) : (
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-1.5">
                            {!isTrashed && (
                              <button
                                type="button"
                                onClick={() => onToggleStarDoc(doc.id)}
                                className="mt-0.5 p-0.5 text-neutral-400 hover:text-amber-500 shrink-0 cursor-pointer"
                                aria-label={doc.starred ? 'Remove star' : 'Star document'}
                              >
                                <Star
                                  className={`w-3.5 h-3.5 ${
                                    doc.starred ? 'fill-amber-400 text-amber-500' : ''
                                  }`}
                                />
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                if (!isTrashed) {
                                  setActiveView('editor');
                                  onSelectDoc(doc.id);
                                  if (window.innerWidth < 1024) setSidebarOpen(false);
                                }
                              }}
                              className={`flex-1 min-w-0 text-left ${isTrashed ? 'cursor-default' : 'cursor-pointer'}`}
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-xs font-semibold">
                                  {doc.title || 'Untitled Document'}
                                </span>
                              </div>
                              <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--silo-muted)]">
                                <span className="font-mono tabular-nums">
                                  {formatDate(doc.updatedAt)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">{doc.wordCount}w</span>
                                {doc.encrypted && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <Lock
                                      className="w-3 h-3 text-emerald-700 dark:text-emerald-400"
                                      aria-label="Encrypted"
                                    />
                                  </>
                                )}
                              </div>
                            </button>

                            {!isTrashed ? (
                              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingId(doc.id);
                                    setRenameText(doc.title);
                                  }}
                                  className="p-1 text-[10px] text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800 hover:text-[var(--silo-ink)] cursor-pointer"
                                  title="Rename"
                                >
                                  Rename
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDuplicateDoc(doc.id)}
                                  className="p-1 text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                                  title="Duplicate"
                                  aria-label="Duplicate"
                                >
                                  <Copy className="w-3 h-3" />
                                </button>
                                {onArchiveDoc && (
                                  <button
                                    type="button"
                                    onClick={() => onArchiveDoc(doc.id, !doc.archivedAt)}
                                    className="p-1 text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                                    title={doc.archivedAt ? 'Unarchive' : 'Archive'}
                                  >
                                    <Archive className="w-3 h-3" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onDeleteDoc(doc.id)}
                                  className="p-1 text-neutral-500 hover:bg-rose-100 dark:hover:bg-rose-950/60 hover:text-rose-700 cursor-pointer"
                                  title="Move to Trash"
                                  aria-label="Move document to Trash"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => onRestoreDoc(doc.id)}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium text-[var(--silo-accent)] cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  Restore
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onPermanentDeleteDoc(doc.id)}
                                  className="px-1.5 py-0.5 text-[11px] font-medium text-rose-600 cursor-pointer"
                                >
                                  Delete
                                </button>
                              </div>
                            )}
                          </div>

                          {!isTrashed && activeFolders.length > 0 && (
                            <div className="pl-5 hidden group-hover:block focus-within:block">
                              <select
                                value={doc.folderId ?? ''}
                                onChange={(e) =>
                                  onMoveDocToFolder(doc.id, e.target.value ? e.target.value : null)
                                }
                                aria-label="Move document to notebook"
                                className="w-full border border-[var(--silo-border)] bg-[var(--silo-surface)] px-1.5 py-0.5 text-[11px] text-[var(--silo-ink)] focus:outline-none cursor-pointer"
                              >
                                <option value="">No notebook</option>
                                {activeFolders.map((f) => (
                                  <option key={f.id} value={f.id}>
                                    Notebook: {f.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {/* Bottom Storage Status, Settings, Backup & Privacy Guide */}
        <div className="border-t border-[var(--silo-border)] p-2.5 space-y-2 text-xs">
          {storageInfo?.isSafariTabRisk && (
            <div className="border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-2 text-amber-950 dark:text-amber-200">
              <div className="flex items-center gap-1.5 font-semibold text-[11px]">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Safari Tip: Add to Home Screen</span>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between text-[11px] font-mono text-[var(--silo-muted)]">
            <span className="inline-flex items-center gap-1.5 truncate">
              <HardDrive className="w-3.5 h-3.5 shrink-0" />
              <span>{storageInfo?.persisted ? 'Durable local storage' : 'Saved on device'}</span>
            </span>
            <button
              type="button"
              onClick={() => navToView('settings')}
              className="inline-flex items-center gap-1 text-[var(--silo-ink)] hover:text-[var(--silo-accent)] font-sans font-medium cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Settings</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onOpenBackup}
              className="flex-1 border border-[var(--silo-border)] bg-[var(--silo-surface)] px-2 py-1.5 font-medium text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 whitespace-nowrap cursor-pointer"
            >
              Safe Backup
            </button>
            <button
              type="button"
              onClick={onOpenSecurityModel}
              className="inline-flex items-center gap-1 border border-[var(--silo-border)] bg-[var(--silo-surface)] px-2 py-1.5 font-medium text-[var(--silo-accent)] hover:bg-neutral-100 dark:hover:bg-neutral-800 whitespace-nowrap cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Privacy Guide</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
