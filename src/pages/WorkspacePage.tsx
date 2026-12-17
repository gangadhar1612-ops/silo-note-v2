import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Editor, JSONContent } from '@tiptap/core';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, Lock, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { AttachmentsPanel } from '../components/AttachmentsPanel';
import { AuthSyncModal } from '../components/AuthSyncModal';
import { ConflictModal } from '../components/ConflictModal';
import { DevicesView } from '../components/DevicesView';
import { DocumentSidebar } from '../components/DocumentSidebar';
import { EditorCanvas } from '../components/EditorCanvas';
import { ExportModal } from '../components/ExportModal';
import { HeaderBar } from '../components/HeaderBar';
import { HomeView } from '../components/HomeView';
import { JournalView } from '../components/JournalView';
import { KeyboardShortcutsModal } from '../components/KeyboardShortcutsModal';
import { KnowledgeGraphView } from '../components/KnowledgeGraphView';
import { MenuBar } from '../components/MenuBar';
import { MobileBottomToolbar } from '../components/MobileBottomToolbar';
import { MobileHeader } from '../components/MobileHeader';
import { PageSetupModal } from '../components/PageSetupModal';
import { PersonalDictModal } from '../components/PersonalDictModal';
import { PrivateVaultModal } from '../components/PrivateVaultModal';
import { SanctuaryFocusOverlay } from '../components/SanctuaryFocusOverlay';
import { SecurityModelModal } from '../components/SecurityModelModal';
import { SettingsView } from '../components/SettingsView';
import { TimeCapsuleView } from '../components/TimeCapsuleView';
import { Toolbar } from '../components/Toolbar';
import { VaultModal } from '../components/VaultModal';
import { VersionHistoryModal } from '../components/VersionHistoryModal';
import { VoiceRecorderModal } from '../components/VoiceRecorderModal';
import { WelcomeTipsOverlay } from '../components/WelcomeTipsOverlay';
import { WordCountModal } from '../components/WordCountModal';
import { WritingStatsView } from '../components/WritingStatsView';
import { autocorrectEngine } from '../editor/autocorrect/engine';
import { countWordsAndGraphemes } from '../editor/core/segmenter';
import { DEFAULT_WELCOME_DOC, DOC_TEMPLATES, type DocTemplate } from '../editor/core/templates';
import {
  extractInternalLinksFromJSON,
  normalizeLinkTitle,
  rewriteWikiLinksInJSON,
} from '../editor/links/linkUtils';
import { getCurrentSession, subscribeToAuthChanges } from '../services/authService';
import { refreshSyncCounters, startSyncScheduler, syncAllNow } from '../services/syncService';
import {
  usePrivacyStore,
  useSyncStore,
  useVaultStore,
  useWorkspaceStore,
} from '../state/useStores';
import { autosaveController } from '../storage/autosave';
import {
  DEFAULT_PAGE_SETUP,
  db,
  getVaultMeta,
  purgeExpiredTrash,
  restoreDocumentCrashSafe,
  saveDocumentCrashSafe,
  saveFolderCrashSafe,
  softDeleteDocumentCrashSafe,
  softDeleteFolderCrashSafe,
  toggleStarDocument,
  updateDocumentPageSetup,
  updateSyncState,
  type DocumentPageSetup,
  type FolderRecord,
  type StoredDocumentRecord,
} from '../storage/db';
import { importDocumentFile } from '../storage/documentImport';
import { loadPersonalDictionary } from '../storage/personalDictionary';
import { extractPlainTextFromJSON, requestAndInspectStorage } from '../storage/persistence';
import { createDocumentSnapshot, type DecryptedSnapshot } from '../storage/snapshots';
import { saveCustomTemplate } from '../storage/tags';
import {
  initSpellKanglishWorker,
  initializeShuffledPrivacyFonts,
  workerDecryptDoc,
  workerEncryptDoc,
  workerHasCryptoKey,
  workerLockAllNamedVaults,
  workerLockVault,
} from '../workers/workerClient';

interface WorkspacePageProps {
  pwaNeedRefresh: boolean;
  onDismissPwaRefresh: () => void;
  onTriggerPwaRefresh: () => void;
}

export const WorkspacePage: React.FC<WorkspacePageProps> = ({
  pwaNeedRefresh,
  onDismissPwaRefresh,
  onTriggerPwaRefresh,
}) => {
  const {
    setEnabled,
    toggleEnabled,
    inputScript,
    setInputScript,
    setFontsReady,
    bumpDictVersion,
    setPersonalWords,
  } = usePrivacyStore();
  const {
    vaultEnabled,
    unlocked,
    autoLockMinutes,
    lockOnBackground,
    lastActivityAt,
    unlockedVaultIds,
    setVaultEnabled,
    setUnlocked,
    touchActivity,
    lockAllPrivateVaults,
  } = useVaultStore();
  const { setAuthUser } = useSyncStore();
  const {
    activeView,
    setActiveView,
    activeDocId,
    saveState,
    saveError,
    pageSetup,
    counts,
    storageInfo,
    preferences,
    welcomeTipsDismissed,
    safariBannerDismissed,
    setActiveDocId,
    setSaveState,
    setFindOpen,
    setPageSetup,
    setStorageInfo,
    updateSearchIndexEntry,
    clearSearchIndex,
    dismissWelcomeTips,
    dismissSafariBanner,
  } = useWorkspaceStore();

  const documents = useLiveQuery(() => db.documents.toArray(), [], [] as StoredDocumentRecord[]);
  const folders = useLiveQuery(() => db.folders.toArray(), [], [] as FolderRecord[]);

  const [booting, setBooting] = useState(true);
  const [activeDocContent, setActiveDocContent] = useState<JSONContent | null>(null);
  const [activeDocTitle, setActiveDocTitle] = useState('');
  const [activeDocCreatedAt, setActiveDocCreatedAt] = useState(Date.now());
  const [activeDocFolderId, setActiveDocFolderId] = useState<string | null>(null);
  const [activeDocVaultId, setActiveDocVaultId] = useState<string | null>(null);
  const [activeDocStarred, setActiveDocStarred] = useState(false);

  const [vaultModalOpen, setVaultModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [versionHistoryOpen, setVersionHistoryOpen] = useState(false);
  const [pageSetupOpen, setPageSetupOpen] = useState(false);
  const [wordCountOpen, setWordCountOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [personalDictOpen, setPersonalDictOpen] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [authSyncOpen, setAuthSyncOpen] = useState(false);
  const [conflictModalOpen, setConflictModalOpen] = useState(false);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  const [voiceRecorderOpen, setVoiceRecorderOpen] = useState(false);
  const [focusTimerOpen, setFocusTimerOpen] = useState(false);
  const [privateVaultModal, setPrivateVaultModal] = useState<{
    open: boolean;
    folder: FolderRecord | null;
  }>({ open: false, folder: null });
  const [templatePromptOpen, setTemplatePromptOpen] = useState(false);
  const [templateLabelInput, setTemplateLabelInput] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  const [editorInstance, setEditorInstance] = useState<Editor | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const pendingHtmlImportRef = useRef<{ docId: string; html: string } | null>(null);
  const lastAutoSnapshotHashRef = useRef<string>('');
  const renameTimerRef = useRef<number | null>(null);
  const lastCommittedTitleRef = useRef<string>('');

  const activeDocRecord = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? null,
    [documents, activeDocId],
  );

  // Wire autosave status + background sync trigger after saves
  useEffect(() => {
    autosaveController.setListener((status, errMsg) => {
      setSaveState(status, errMsg ?? null);
    });
    autosaveController.setOnSavedHook(() => {
      void refreshSyncCounters();
    });
    return () => {
      autosaveController.setListener(null);
      autosaveController.setOnSavedHook(null);
    };
  }, [setSaveState]);

  // Wire Supabase Auth & Sync Scheduler (safe no-op if Supabase env vars unset)
  useEffect(() => {
    void refreshSyncCounters();
    void getCurrentSession().then((session) => {
      if (session?.user) {
        setAuthUser({ id: session.user.id, email: session.user.email ?? 'Signed-in User' });
        void updateSyncState({ userId: session.user.id });
        void syncAllNow();
      } else {
        setAuthUser(null);
      }
    });

    const unsubAuth = subscribeToAuthChanges((_event, session) => {
      if (session?.user) {
        setAuthUser({ id: session.user.id, email: session.user.email ?? 'Signed-in User' });
        void updateSyncState({ userId: session.user.id });
        void syncAllNow();
      } else {
        setAuthUser(null);
      }
    });

    const stopScheduler = startSyncScheduler();
    return () => {
      unsubAuth();
      stopScheduler();
    };
  }, [setAuthUser]);

  const loadDocumentIntoEditor = useCallback(
    async (record: StoredDocumentRecord) => {
      await autosaveController.flush();

      const vaultIds = useVaultStore.getState().unlockedVaultIds;
      if (record.vaultId && !vaultIds.includes(record.vaultId)) {
        setActiveDocId(record.id);
        setActiveDocTitle(record.title);
        setActiveDocCreatedAt(record.createdAt);
        setActiveDocFolderId(record.folderId ?? null);
        setActiveDocVaultId(record.vaultId);
        setActiveDocStarred(Boolean(record.starred));
        setPageSetup(record.pageSetup ?? DEFAULT_PAGE_SETUP);
        setActiveDocContent(null);
        lastCommittedTitleRef.current = record.title;
        return;
      }

      let content: JSONContent | null = null;
      if (record.encrypted && record.iv && record.ciphertext) {
        try {
          content = await workerDecryptDoc(
            record.id,
            record.schemaVersion || 1,
            record.iv,
            record.ciphertext,
            record.vaultId ?? null,
          );
        } catch {
          if (record.prevIv && record.prevCiphertext) {
            content = await workerDecryptDoc(
              record.id,
              record.schemaVersion || 1,
              record.prevIv,
              record.prevCiphertext,
              record.vaultId ?? null,
            );
          }
        }
      } else {
        content = record.plainContent ??
          record.prevPlainContent ?? {
            type: 'doc',
            content: [{ type: 'paragraph' }],
          };
      }

      if (content) {
        setActiveDocId(record.id);
        setActiveDocTitle(record.title);
        setActiveDocCreatedAt(record.createdAt);
        setActiveDocFolderId(record.folderId ?? null);
        setActiveDocVaultId(record.vaultId ?? null);
        setActiveDocStarred(Boolean(record.starred));
        setPageSetup(record.pageSetup ?? DEFAULT_PAGE_SETUP);
        setActiveDocContent(content);
        lastCommittedTitleRef.current = record.title;
        lastAutoSnapshotHashRef.current = `${record.id}:${JSON.stringify(content)}`;
        updateSearchIndexEntry(record.id, extractPlainTextFromJSON(content));
      }
    },
    [setActiveDocId, setPageSetup, updateSearchIndexEntry],
  );

  const refreshUnlockedDocuments = useCallback(async () => {
    const docs = (await db.documents.toArray()).filter((d) => !d.deletedAt);
    const vaultState = useVaultStore.getState();
    const personal = await loadPersonalDictionary(vaultState.vaultEnabled, vaultState.unlocked);
    setPersonalWords(personal);

    if (docs.length === 0) {
      setActiveDocContent(null);
      setActiveDocId(null);
      return;
    }

    for (const d of docs) {
      if (d.vaultId && !vaultState.unlockedVaultIds.includes(d.vaultId)) continue;
      if (!d.encrypted && d.plainContent) {
        updateSearchIndexEntry(d.id, extractPlainTextFromJSON(d.plainContent));
      } else if (d.encrypted && d.iv && d.ciphertext) {
        try {
          const dec = await workerDecryptDoc(
            d.id,
            d.schemaVersion || 1,
            d.iv,
            d.ciphertext,
            d.vaultId ?? null,
          );
          updateSearchIndexEntry(d.id, extractPlainTextFromJSON(dec));
        } catch {
          // Skip locked records
        }
      }
    }

    const sorted = [...docs].sort((a, b) => b.updatedAt - a.updatedAt);
    const target = sorted.find((d) => d.id === activeDocId) ?? sorted[0];
    if (target) {
      await loadDocumentIntoEditor(target);
    }
  }, [activeDocId, loadDocumentIntoEditor, setActiveDocId, setPersonalWords, updateSearchIndexEntry]);

  // 100% Offline Boot: Trash purge, fonts, dictionaries, storage persistence, local docs
  useEffect(() => {
    let mounted = true;
    const boot = async () => {
      try {
        await purgeExpiredTrash(7).catch(() => 0);

        void initSpellKanglishWorker().catch(() => {});
        void autocorrectEngine.initialize().then(() => {
          if (mounted) bumpDictVersion();
        });

        const [shuffleMs, storage, vaultMeta, existingDocs] = await Promise.all([
          initializeShuffledPrivacyFonts().catch(() => null),
          requestAndInspectStorage(),
          getVaultMeta(),
          db.documents.toArray(),
        ]);

        if (!mounted) return;

        if (shuffleMs !== null) {
          setFontsReady(true, shuffleMs);
        }
        setStorageInfo(storage);

        const activeDocs = existingDocs.filter((d) => !d.deletedAt);

        if (vaultMeta?.enabled) {
          const hasKey = await workerHasCryptoKey().catch(() => false);
          setVaultEnabled(true);
          setUnlocked(hasKey);
          if (!hasKey) {
            setVaultModalOpen(true);
          } else {
            await refreshUnlockedDocuments();
          }
        } else {
          setVaultEnabled(false);
          setUnlocked(true);
          const personal = await loadPersonalDictionary(false, true);
          if (mounted) setPersonalWords(personal);

          if (activeDocs.length === 0) {
            const text = extractPlainTextFromJSON(DEFAULT_WELCOME_DOC.content);
            const { words } = countWordsAndGraphemes(text);
            const now = Date.now();
            const welcomeRecord: StoredDocumentRecord = {
              id: crypto.randomUUID(),
              title: DEFAULT_WELCOME_DOC.title,
              createdAt: now,
              updatedAt: now,
              wordCount: words,
              encrypted: false,
              schemaVersion: 1,
              plainContent: DEFAULT_WELCOME_DOC.content,
              starred: false,
              pageSetup: DEFAULT_PAGE_SETUP,
              folderId: null,
              deletedAt: null,
              syncStatus: 'local-only',
            };
            await saveDocumentCrashSafe(welcomeRecord);
            await loadDocumentIntoEditor(welcomeRecord);
          } else {
            const sorted = [...activeDocs].sort((a, b) => b.updatedAt - a.updatedAt);
            await loadDocumentIntoEditor(sorted[0]);
            for (const d of activeDocs) {
              if (!d.vaultId && d.plainContent) {
                updateSearchIndexEntry(d.id, extractPlainTextFromJSON(d.plainContent));
              }
            }
          }

          if (mounted && !useWorkspaceStore.getState().welcomeTipsDismissed) {
            setWelcomeOpen(true);
          }
        }
      } finally {
        if (mounted) setBooting(false);
      }
    };

    void boot();
    return () => {
      mounted = false;
      void autosaveController.flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLockVaultNow = useCallback(async () => {
    await autosaveController.flush();
    autosaveController.cancel();
    await workerLockVault();
    await workerLockAllNamedVaults();
    lockAllPrivateVaults();
    autocorrectEngine.setPersonalDictionary([]);
    setPersonalWords([]);
    setUnlocked(false);
    setActiveDocContent(null);
    clearSearchIndex();
    if (vaultEnabled) {
      setVaultModalOpen(true);
    }
  }, [clearSearchIndex, lockAllPrivateVaults, setPersonalWords, setUnlocked, vaultEnabled]);

  // Inactivity Auto-Lock Timer + Background Tab Lock
  useEffect(() => {
    if ((!vaultEnabled || !unlocked) && unlockedVaultIds.length === 0) return;

    const interval = window.setInterval(() => {
      if (autoLockMinutes > 0 && Date.now() - lastActivityAt >= autoLockMinutes * 60_000) {
        if (vaultEnabled && unlocked) {
          void handleLockVaultNow();
        } else if (unlockedVaultIds.length > 0) {
          void workerLockAllNamedVaults().then(() => {
            lockAllPrivateVaults();
            if (activeDocVaultId) setActiveDocContent(null);
          });
        }
      }
    }, 15_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden' && lockOnBackground) {
        if (vaultEnabled && unlocked) {
          void handleLockVaultNow();
        } else if (unlockedVaultIds.length > 0) {
          void workerLockAllNamedVaults().then(() => {
            lockAllPrivateVaults();
            if (activeDocVaultId) setActiveDocContent(null);
          });
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [
    activeDocVaultId,
    autoLockMinutes,
    handleLockVaultNow,
    lastActivityAt,
    lockAllPrivateVaults,
    lockOnBackground,
    unlocked,
    unlockedVaultIds.length,
    vaultEnabled,
  ]);

  // Automatic 15-minute local version snapshots
  useEffect(() => {
    if (!activeDocId || (vaultEnabled && !unlocked)) return;
    if (activeDocVaultId && !unlockedVaultIds.includes(activeDocVaultId)) return;

    const timer = window.setInterval(() => {
      const content = editorRef.current?.getJSON() ?? activeDocContent;
      if (!content) return;
      const sig = `${activeDocId}:${JSON.stringify(content)}`;
      if (sig === lastAutoSnapshotHashRef.current) return;
      lastAutoSnapshotHashRef.current = sig;
      const text = extractPlainTextFromJSON(content);
      const { words } = countWordsAndGraphemes(text);
      void createDocumentSnapshot({
        docId: activeDocId,
        title: activeDocTitle || 'Untitled Document',
        wordCount: words,
        content,
        encrypted: vaultEnabled || Boolean(activeDocVaultId),
        vaultId: activeDocVaultId,
        isManual: false,
      });
    }, 15 * 60_000);

    return () => window.clearInterval(timer);
  }, [
    activeDocContent,
    activeDocId,
    activeDocTitle,
    activeDocVaultId,
    unlocked,
    unlockedVaultIds,
    vaultEnabled,
  ]);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      touchActivity();
      const isMod = e.ctrlKey || e.metaKey;

      if (
        (e.altKey && !isMod && e.key.toLowerCase() === 'p') ||
        (isMod && e.shiftKey && e.key.toLowerCase() === 'h')
      ) {
        e.preventDefault();
        toggleEnabled();
        return;
      }

      if (
        e.altKey &&
        e.shiftKey &&
        !isMod &&
        (e.code === 'KeyK' || e.key.toLowerCase() === 'k')
      ) {
        e.preventDefault();
        setInputScript(inputScript === 'kn' ? 'en' : 'kn');
        return;
      }

      if (isMod && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true, false);
        return;
      }

      if (isMod && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setFindOpen(true, true);
        return;
      }

      if (isMod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void autosaveController.flush();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inputScript, setFindOpen, setInputScript, toggleEnabled, touchActivity]);

  const handleReshuffleFonts = async () => {
    const ms = await initializeShuffledPrivacyFonts();
    setFontsReady(true, ms);
  };

  const propagateWikiLinkRename = useCallback(
    async (oldTitle: string, newTitle: string, targetId: string) => {
      const cleanOld = oldTitle.trim();
      const cleanNew = newTitle.trim();
      if (!cleanOld || !cleanNew || normalizeLinkTitle(cleanOld) === normalizeLinkTitle(cleanNew)) {
        return;
      }

      const all = await db.documents.filter((d) => !d.deletedAt && d.id !== targetId).toArray();
      const oldNorm = normalizeLinkTitle(cleanOld);
      const vaultIds = useVaultStore.getState().unlockedVaultIds;

      for (const d of all) {
        if (d.vaultId && !vaultIds.includes(d.vaultId)) continue;
        const hasLinkRef = (d.internalLinks ?? []).some((l) => normalizeLinkTitle(l) === oldNorm);
        if (!hasLinkRef && d.encrypted) continue;

        let content: JSONContent | undefined = d.plainContent;
        if (d.encrypted && d.iv && d.ciphertext) {
          try {
            content = await workerDecryptDoc(
              d.id,
              d.schemaVersion || 1,
              d.iv,
              d.ciphertext,
              d.vaultId ?? null,
            );
          } catch {
            continue;
          }
        }
        if (!content) continue;
        const { content: rewritten, changed } = rewriteWikiLinksInJSON(content, cleanOld, cleanNew);
        if (!changed) continue;

        const updatedLinks = extractInternalLinksFromJSON(rewritten);
        if (d.encrypted) {
          const enc = await workerEncryptDoc(d.id, 1, rewritten, d.vaultId ?? null);
          await saveDocumentCrashSafe({
            ...d,
            iv: enc.iv,
            ciphertext: enc.ciphertext,
            internalLinks: updatedLinks,
            updatedAt: Date.now(),
          });
        } else {
          await saveDocumentCrashSafe({
            ...d,
            plainContent: rewritten,
            internalLinks: updatedLinks,
            updatedAt: Date.now(),
          });
        }
        updateSearchIndexEntry(d.id, extractPlainTextFromJSON(rewritten));
      }
    },
    [updateSearchIndexEntry],
  );

  const handleSelectDoc = async (id: string) => {
    setActiveView('editor');
    if (id === activeDocId && activeDocContent) return;
    const rec = await db.documents.get(id);
    if (rec && !rec.deletedAt) {
      await loadDocumentIntoEditor(rec);
    }
  };

  const handleCreateDoc = async (template: DocTemplate, folderId: string | null = null) => {
    if (vaultEnabled && !unlocked) return;
    const resolvedFolderId = folderId ?? preferences.defaultNotebookId ?? null;
    const folder = resolvedFolderId ? folders.find((f) => f.id === resolvedFolderId) : undefined;
    const docVaultId = folder?.isVault ? folder.id : null;

    if (docVaultId && !unlockedVaultIds.includes(docVaultId)) {
      if (folder) setPrivateVaultModal({ open: true, folder });
      return;
    }

    await autosaveController.flush();
    const id = crypto.randomUUID();
    const now = Date.now();
    const text = extractPlainTextFromJSON(template.content);
    const { words } = countWordsAndGraphemes(text);
    const shouldEncrypt = vaultEnabled || Boolean(docVaultId);

    let record: StoredDocumentRecord;
    if (shouldEncrypt) {
      const { iv, ciphertext } = await workerEncryptDoc(id, 1, template.content, docVaultId);
      record = {
        id,
        title: template.title,
        createdAt: now,
        updatedAt: now,
        wordCount: words,
        encrypted: true,
        schemaVersion: 1,
        iv,
        ciphertext,
        starred: false,
        pageSetup: DEFAULT_PAGE_SETUP,
        folderId: resolvedFolderId,
        vaultId: docVaultId,
        docType: template.docType ?? 'note',
        tags: [],
        internalLinks: extractInternalLinksFromJSON(template.content),
        deletedAt: null,
        archivedAt: null,
        syncStatus: 'local-only',
      };
    } else {
      record = {
        id,
        title: template.title,
        createdAt: now,
        updatedAt: now,
        wordCount: words,
        encrypted: false,
        schemaVersion: 1,
        plainContent: template.content,
        starred: false,
        pageSetup: DEFAULT_PAGE_SETUP,
        folderId: resolvedFolderId,
        vaultId: null,
        docType: template.docType ?? 'note',
        tags: [],
        internalLinks: extractInternalLinksFromJSON(template.content),
        deletedAt: null,
        archivedAt: null,
        syncStatus: 'local-only',
      };
    }

    await saveDocumentCrashSafe(record);
    await loadDocumentIntoEditor(record);
    setActiveView('editor');
    return record;
  };

  const handleNavigateWikiLink = async (targetTitle: string) => {
    const norm = normalizeLinkTitle(targetTitle);
    const match = documents.find(
      (d) => !d.deletedAt && normalizeLinkTitle(d.title || '') === norm,
    );
    if (match) {
      await handleSelectDoc(match.id);
      return;
    }

    await handleCreateDoc(
      {
        id: 'wiki-target',
        label: targetTitle,
        title: targetTitle,
        content: {
          type: 'doc',
          content: [
            { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: targetTitle }] },
            { type: 'paragraph' },
          ],
        },
      },
      activeDocFolderId,
    );
  };

  const handleImportFile = async (file: File) => {
    if (vaultEnabled && !unlocked) return;
    setImportError(null);
    try {
      const imported = await importDocumentFile(file);
      const initialContent: JSONContent = imported.content ?? {
        type: 'doc',
        content: [{ type: 'paragraph' }],
      };
      const created = await handleCreateDoc({
        id: 'import',
        label: 'Imported Document',
        title: imported.title,
        content: initialContent,
      });
      if (created && imported.html) {
        pendingHtmlImportRef.current = { docId: created.id, html: imported.html };
        if (editorRef.current) {
          editorRef.current.commands.setContent(imported.html);
        }
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not open that file.');
      window.setTimeout(() => setImportError(null), 4000);
    }
  };

  const handleTitleChange = (title: string) => {
    setActiveDocTitle(title);
    if (!activeDocId) return;
    const content = editorRef.current?.getJSON() ?? activeDocContent;
    if (!content) return;
    const text = extractPlainTextFromJSON(content);
    const { words } = countWordsAndGraphemes(text);
    const shouldEncrypt = vaultEnabled || Boolean(activeDocVaultId);

    autosaveController.schedule({
      docId: activeDocId,
      title,
      createdAt: activeDocCreatedAt,
      wordCount: words,
      content,
      encrypted: shouldEncrypt,
      starred: activeDocStarred,
      pageSetup,
      folderId: activeDocFolderId,
      vaultId: activeDocVaultId,
    });

    if (renameTimerRef.current !== null) {
      window.clearTimeout(renameTimerRef.current);
    }
    const prevTitle = lastCommittedTitleRef.current;
    const docIdForRename = activeDocId;
    renameTimerRef.current = window.setTimeout(() => {
      if (prevTitle && title.trim() && normalizeLinkTitle(prevTitle) !== normalizeLinkTitle(title)) {
        void propagateWikiLinkRename(prevTitle, title, docIdForRename);
        lastCommittedTitleRef.current = title;
      }
    }, 1500);
  };

  const handleContentChanged = useCallback(
    (content: JSONContent, wordCount: number) => {
      setActiveDocContent(content);
      if (!activeDocId) return;
      updateSearchIndexEntry(activeDocId, extractPlainTextFromJSON(content));
      autosaveController.schedule({
        docId: activeDocId,
        title: activeDocTitle,
        createdAt: activeDocCreatedAt,
        wordCount,
        content,
        encrypted: vaultEnabled || Boolean(activeDocVaultId),
        starred: activeDocStarred,
        pageSetup,
        folderId: activeDocFolderId,
        vaultId: activeDocVaultId,
      });
    },
    [
      activeDocId,
      activeDocTitle,
      activeDocCreatedAt,
      activeDocFolderId,
      activeDocVaultId,
      activeDocStarred,
      pageSetup,
      vaultEnabled,
      updateSearchIndexEntry,
    ],
  );

  const handleToggleStarDoc = async (id: string) => {
    if (vaultEnabled && !unlocked) return;
    const next = await toggleStarDocument(id);
    if (id === activeDocId) {
      setActiveDocStarred(next);
    }
  };

  const handleArchiveDoc = async (id: string, archived: boolean) => {
    const existing = await db.documents.get(id);
    if (!existing) return;
    await saveDocumentCrashSafe({
      ...existing,
      archivedAt: archived ? Date.now() : null,
      updatedAt: Date.now(),
    });
  };

  const handlePageSetupChange = async (next: DocumentPageSetup) => {
    setPageSetup(next);
    if (activeDocId) {
      await updateDocumentPageSetup(activeDocId, next);
    }
  };

  const handleRenameDoc = async (id: string, newTitle: string) => {
    const existing = await db.documents.get(id);
    if (!existing) return;
    const oldTitle = existing.title;
    await saveDocumentCrashSafe({
      ...existing,
      title: newTitle,
      updatedAt: Date.now(),
    });
    if (id === activeDocId) {
      setActiveDocTitle(newTitle);
      lastCommittedTitleRef.current = newTitle;
    }
    await propagateWikiLinkRename(oldTitle, newTitle, id);
  };

  const handleDuplicateDoc = async (id: string) => {
    if (vaultEnabled && !unlocked) return;
    const src = await db.documents.get(id);
    if (!src) return;
    let content: JSONContent | undefined = src.plainContent;
    if (src.encrypted && src.iv && src.ciphertext) {
      content = await workerDecryptDoc(
        src.id,
        src.schemaVersion || 1,
        src.iv,
        src.ciphertext,
        src.vaultId ?? null,
      );
    }
    if (!content) return;

    const copyId = crypto.randomUUID();
    const now = Date.now();
    const copyTitle = `${src.title || 'Untitled Document'} (Copy)`;
    const shouldEncrypt = vaultEnabled || Boolean(src.vaultId);

    if (shouldEncrypt) {
      const { iv, ciphertext } = await workerEncryptDoc(copyId, 1, content, src.vaultId ?? null);
      await saveDocumentCrashSafe({
        id: copyId,
        title: copyTitle,
        createdAt: now,
        updatedAt: now,
        wordCount: src.wordCount,
        encrypted: true,
        schemaVersion: 1,
        iv,
        ciphertext,
        starred: false,
        pageSetup: src.pageSetup ?? DEFAULT_PAGE_SETUP,
        folderId: src.folderId ?? null,
        vaultId: src.vaultId ?? null,
        tags: src.tags ?? [],
        internalLinks: src.internalLinks ?? [],
        deletedAt: null,
      });
    } else {
      await saveDocumentCrashSafe({
        id: copyId,
        title: copyTitle,
        createdAt: now,
        updatedAt: now,
        wordCount: src.wordCount,
        encrypted: false,
        schemaVersion: 1,
        plainContent: content,
        starred: false,
        pageSetup: src.pageSetup ?? DEFAULT_PAGE_SETUP,
        folderId: src.folderId ?? null,
        vaultId: null,
        tags: src.tags ?? [],
        internalLinks: src.internalLinks ?? [],
        deletedAt: null,
      });
    }
  };

  const handleDeleteDoc = async (id: string) => {
    await softDeleteDocumentCrashSafe(id);
    const remaining = (await db.documents.toArray()).filter((d) => !d.deletedAt);
    if (remaining.length === 0) {
      await handleCreateDoc({
        id: 'blank',
        label: 'Blank Document',
        title: 'Untitled Document',
        content: { type: 'doc', content: [{ type: 'paragraph' }] },
      });
    } else if (id === activeDocId) {
      const sorted = [...remaining].sort((a, b) => b.updatedAt - a.updatedAt);
      await loadDocumentIntoEditor(sorted[0]);
    }
  };

  const handleRestoreDoc = async (id: string) => {
    await restoreDocumentCrashSafe(id);
  };

  const handlePermanentDeleteDoc = async (id: string) => {
    await db.transaction('rw', db.documents, db.snapshots, async () => {
      await db.documents.delete(id);
      await db.snapshots.where('docId').equals(id).delete();
    });
  };

  const handleMoveDocToFolder = async (docId: string, folderId: string | null) => {
    const doc = await db.documents.get(docId);
    if (!doc) return;
    await saveDocumentCrashSafe({
      ...doc,
      folderId,
      updatedAt: Date.now(),
    });
    if (docId === activeDocId) {
      setActiveDocFolderId(folderId);
    }
  };

  const handleCreateFolder = async (name: string, parentId: string | null = null, color = '#3730A3') => {
    const now = Date.now();
    await saveFolderCrashSafe({
      id: crypto.randomUUID(),
      name,
      parentId,
      color,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      localVersion: 1,
      serverVersion: 0,
      syncStatus: 'local-only',
      ownerUserId: null,
    });
  };

  const handleRenameFolder = async (id: string, name: string) => {
    const folder = await db.folders.get(id);
    if (!folder) return;
    await saveFolderCrashSafe({
      ...folder,
      name,
      updatedAt: Date.now(),
    });
  };

  const handleUpdateFolderMeta = async (
    id: string,
    patch: { color?: string; pinned?: boolean; coverPattern?: string },
  ) => {
    const folder = await db.folders.get(id);
    if (!folder) return;
    await saveFolderCrashSafe({
      ...folder,
      ...patch,
      updatedAt: Date.now(),
    });
  };

  const handleDeleteFolder = async (id: string) => {
    await softDeleteFolderCrashSafe(id);
    if (activeDocFolderId === id) {
      setActiveDocFolderId(null);
    }
  };

  const handleCreateManualSnapshot = async () => {
    if (!activeDocId) return;
    const content = editorRef.current?.getJSON() ?? activeDocContent;
    if (!content) return;
    const text = extractPlainTextFromJSON(content);
    const { words } = countWordsAndGraphemes(text);
    await createDocumentSnapshot({
      docId: activeDocId,
      title: activeDocTitle || 'Untitled Document',
      wordCount: words,
      content,
      encrypted: vaultEnabled || Boolean(activeDocVaultId),
      vaultId: activeDocVaultId,
      isManual: true,
    });
  };

  const handleRestoreSnapshot = async (snapshot: DecryptedSnapshot) => {
    if (!activeDocId) return;

    // Auto-save current state as a safety snapshot BEFORE overwriting with historical snapshot
    const currentContent = editorRef.current?.getJSON() ?? activeDocContent;
    if (currentContent) {
      const curText = extractPlainTextFromJSON(currentContent);
      const { words: curWords } = countWordsAndGraphemes(curText);
      await createDocumentSnapshot({
        docId: activeDocId,
        title: `${activeDocTitle || 'Untitled Document'} (Pre-restore auto-save)`,
        wordCount: curWords,
        content: currentContent,
        encrypted: vaultEnabled || Boolean(activeDocVaultId),
        vaultId: activeDocVaultId,
        isManual: false,
      });
    }

    setActiveDocContent(snapshot.content);
    if (editorRef.current) {
      editorRef.current.commands.setContent(snapshot.content);
    }
    const text = extractPlainTextFromJSON(snapshot.content);
    const { words } = countWordsAndGraphemes(text);
    autosaveController.schedule({
      docId: activeDocId,
      title: activeDocTitle || snapshot.title,
      createdAt: activeDocCreatedAt,
      wordCount: words,
      content: snapshot.content,
      encrypted: vaultEnabled || Boolean(activeDocVaultId),
      starred: activeDocStarred,
      pageSetup,
      folderId: activeDocFolderId,
      vaultId: activeDocVaultId,
    });
    await autosaveController.flush();
  };

  const handleSubmitCustomTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = editorRef.current?.getJSON() ?? activeDocContent;
    if (!content) return;
    await saveCustomTemplate({
      label: templateLabelInput.trim() || activeDocTitle || 'Custom Template',
      title: activeDocTitle || 'Untitled Document',
      content,
    });
    setTemplateLabelInput('');
    setTemplatePromptOpen(false);
  };

  const getCurrentContent = () => editorRef.current?.getJSON() ?? activeDocContent;

  const isDocInLockedPrivateVault = Boolean(
    activeDocVaultId && !unlockedVaultIds.includes(activeDocVaultId),
  );
  const activePrivateVaultFolder = activeDocVaultId
    ? folders.find((f) => f.id === activeDocVaultId) ?? null
    : null;

  const defaultTemplate =
    DOC_TEMPLATES.find((t) => t.id === preferences.defaultTemplateId) ?? DOC_TEMPLATES[0];

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[var(--silo-canvas)] text-[var(--silo-ink)]">
      {/* PWA Prompt-to-Update Banner */}
      {pwaNeedRefresh && (
        <div className="flex items-center justify-between gap-4 border-b border-indigo-800 bg-indigo-700 px-4 py-1.5 text-xs text-white">
          <span>A newer offline version of silo-book is ready.</span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onTriggerPwaRefresh}
              className="inline-flex items-center gap-1 bg-white px-2.5 py-0.5 font-semibold text-indigo-800 hover:bg-neutral-100 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              Reload Now
            </button>
            <button
              type="button"
              onClick={onDismissPwaRefresh}
              className="text-white/85 hover:text-white cursor-pointer"
            >
              Later
            </button>
          </div>
        </div>
      )}

      {/* Safari Home Screen Durability Banner */}
      {storageInfo?.isSafariTabRisk && !safariBannerDismissed && (
        <div className="flex items-center justify-between gap-3 border-b border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 px-4 py-1.5 text-xs text-amber-950 dark:text-amber-100">
          <span>
            <strong>Tip for Safari:</strong> Add this app to your Home Screen or Dock (Share → Add to
            Home Screen) so Safari never clears your saved notes after 7 inactive days.
          </span>
          <button
            type="button"
            onClick={dismissSafariBanner}
            className="p-1 text-amber-800 dark:text-amber-200 hover:opacity-75 shrink-0 cursor-pointer"
            aria-label="Dismiss Safari tip"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Import Error Notice */}
      {importError && (
        <div className="flex items-center justify-between gap-4 border-b border-rose-800 bg-rose-700 px-4 py-1.5 text-xs text-white">
          <span>{importError}</span>
          <button
            type="button"
            onClick={() => setImportError(null)}
            className="text-white/85 hover:text-white cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Save Error / QuotaExceeded Recovery Banner */}
      {saveState === 'error' && (
        <div className="flex items-center justify-between gap-4 border-b border-rose-800 bg-rose-700 px-4 py-2 text-xs text-white">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{saveError || 'Save failed — download a Safe Backup file right away.'}</span>
          </div>
          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            className="bg-white px-3 py-1 font-semibold text-rose-800 hover:bg-neutral-100 shrink-0 cursor-pointer"
          >
            Save Safe Backup
          </button>
        </div>
      )}

      {/* Desktop Top Header + Menu Bar + Formatting Toolbar */}
      <HeaderBar
        docTitle={activeDocTitle}
        docStarred={activeDocStarred}
        titleInputRef={titleInputRef}
        onTitleChange={handleTitleChange}
        onToggleStar={() => {
          if (activeDocId) void handleToggleStarDoc(activeDocId);
        }}
        onToggleShield={toggleEnabled}
        onOpenVault={() => setVaultModalOpen(true)}
        onOpenExport={() => setExportModalOpen(true)}
        onLockNow={() => void handleLockVaultNow()}
        onNewDoc={() => void handleCreateDoc(defaultTemplate, activeDocFolderId)}
        onOpenSearch={() => {
          setActiveView('editor');
          setFindOpen(true, false);
        }}
        onOpenAuthSync={() => setAuthSyncOpen(true)}
        onOpenFocusTimer={() => setFocusTimerOpen((v) => !v)}
      />

      {activeView === 'editor' && (
        <>
          <MenuBar
            editor={editorInstance}
            activeDocStarred={activeDocStarred}
            onCreateDoc={(tpl) => void handleCreateDoc(tpl, activeDocFolderId)}
            onImportFile={(file) => void handleImportFile(file)}
            onDuplicateActive={() => {
              if (activeDocId) void handleDuplicateDoc(activeDocId);
            }}
            onSaveAsTemplate={() => {
              setTemplateLabelInput(activeDocTitle || 'My Template');
              setTemplatePromptOpen(true);
            }}
            onFocusTitle={() => titleInputRef.current?.focus()}
            onToggleStar={() => {
              if (activeDocId) void handleToggleStarDoc(activeDocId);
            }}
            onDeleteActive={() => {
              if (activeDocId) void handleDeleteDoc(activeDocId);
            }}
            onOpenVersionHistory={() => setVersionHistoryOpen(true)}
            onOpenPageSetup={() => setPageSetupOpen(true)}
            onOpenExport={() => setExportModalOpen(true)}
            onOpenWordCount={() => setWordCountOpen(true)}
            onOpenPersonalDict={() => setPersonalDictOpen(true)}
            onOpenWelcomeTips={() => setWelcomeOpen(true)}
            onOpenSecurityModel={() => setSecurityModalOpen(true)}
            onOpenShortcuts={() => setShortcutsOpen(true)}
          />

          <Toolbar
            editor={editorInstance}
            onReshuffleFonts={() => void handleReshuffleFonts()}
            onOpenSecurityModel={() => setSecurityModalOpen(true)}
          />
        </>
      )}

      {/* Mobile Compact Header */}
      <MobileHeader
        editor={editorInstance}
        docTitle={activeDocTitle}
        onTitleChange={handleTitleChange}
        onToggleShield={toggleEnabled}
        onOpenVault={() => setVaultModalOpen(true)}
        onLockNow={() => void handleLockVaultNow()}
        onOpenExport={() => setExportModalOpen(true)}
        onOpenVersionHistory={() => setVersionHistoryOpen(true)}
        onOpenPageSetup={() => setPageSetupOpen(true)}
        onOpenWordCount={() => setWordCountOpen(true)}
        onOpenSecurityModel={() => setSecurityModalOpen(true)}
        onOpenAuthSync={() => setAuthSyncOpen(true)}
      />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <DocumentSidebar
          editor={editorInstance}
          documents={documents}
          folders={folders}
          onSelectDoc={(id) => void handleSelectDoc(id)}
          onCreateDoc={(tpl, folderId) => void handleCreateDoc(tpl, folderId)}
          onRenameDoc={(id, title) => void handleRenameDoc(id, title)}
          onDuplicateDoc={(id) => void handleDuplicateDoc(id)}
          onToggleStarDoc={(id) => void handleToggleStarDoc(id)}
          onArchiveDoc={(id, arch) => void handleArchiveDoc(id, arch)}
          onDeleteDoc={(id) => void handleDeleteDoc(id)}
          onRestoreDoc={(id) => void handleRestoreDoc(id)}
          onPermanentDeleteDoc={(id) => void handlePermanentDeleteDoc(id)}
          onMoveDocToFolder={(docId, fId) => void handleMoveDocToFolder(docId, fId)}
          onCreateFolder={(name, pId, col) => void handleCreateFolder(name, pId, col)}
          onRenameFolder={(id, name) => void handleRenameFolder(id, name)}
          onUpdateFolderMeta={(id, patch) => void handleUpdateFolderMeta(id, patch)}
          onDeleteFolder={(id) => void handleDeleteFolder(id)}
          onOpenPrivateVaultModal={(folder) =>
            setPrivateVaultModal({ open: true, folder: folder ?? null })
          }
          onOpenSecurityModel={() => setSecurityModalOpen(true)}
          onOpenBackup={() => setExportModalOpen(true)}
        />

        {booting ? (
          <main className="flex-1 flex items-center justify-center bg-[var(--silo-canvas)]">
            <div className="text-xs font-mono uppercase tracking-[0.1em] text-[var(--silo-muted)]">
              Opening sanctuary...
            </div>
          </main>
        ) : vaultEnabled && !unlocked ? (
          <main className="flex-1 flex items-center justify-center bg-[var(--silo-canvas)] p-6">
            <div className="w-full max-w-md border border-neutral-900 dark:border-neutral-700 bg-[var(--silo-surface)] p-8 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 text-[var(--silo-accent)]">
                <Lock className="w-5 h-5" />
              </div>
              <h1 className="mt-4 text-lg font-bold tracking-tight text-[var(--silo-ink)]">
                Notes Locked
              </h1>
              <p className="mt-2 text-xs leading-relaxed text-[var(--silo-muted)]">
                Your saved notes are locked on this device. Enter your password or Recovery Key to
                keep writing.
              </p>
              <div className="mt-6 flex items-center justify-center">
                <button
                  type="button"
                  onClick={() => setVaultModalOpen(true)}
                  className="inline-flex items-center gap-2 silo-accent-bg px-5 py-2.5 text-xs font-semibold text-white cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Unlock Notes
                </button>
              </div>
            </div>
          </main>
        ) : activeView === 'home' ? (
          <HomeView
            documents={documents}
            folders={folders}
            onSelectDoc={(id) => void handleSelectDoc(id)}
            onCreateDoc={(tpl, folderId) => void handleCreateDoc(tpl, folderId)}
          />
        ) : activeView === 'journal' || activeView === 'timeline' ? (
          <JournalView onOpenDoc={(id) => void handleSelectDoc(id)} />
        ) : activeView === 'capsules' ? (
          <TimeCapsuleView />
        ) : activeView === 'graph' ? (
          <KnowledgeGraphView onSelectDoc={(id) => void handleSelectDoc(id)} />
        ) : activeView === 'stats' ? (
          <WritingStatsView />
        ) : activeView === 'devices' ? (
          <DevicesView />
        ) : activeView === 'settings' ? (
          <SettingsView
            onOpenVault={() => setVaultModalOpen(true)}
            onOpenExport={() => setExportModalOpen(true)}
            onOpenAuthSync={() => setAuthSyncOpen(true)}
            onResetWorkspaceAfterClear={async () => {
              setActiveDocId(null);
              setActiveDocContent(null);
              await handleCreateDoc(DEFAULT_WELCOME_DOC, null);
            }}
          />
        ) : isDocInLockedPrivateVault ? (
          <main className="flex-1 flex items-center justify-center bg-[var(--silo-canvas)] p-6">
            <div className="w-full max-w-md border border-neutral-900 dark:border-neutral-700 bg-[var(--silo-surface)] p-8 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center border border-[var(--silo-border)] text-[var(--silo-accent)]">
                <Lock className="w-5 h-5" />
              </div>
              <h1 className="mt-4 text-lg font-bold text-[var(--silo-ink)]">
                {activePrivateVaultFolder?.name ?? 'Private Vault Notebook'} Locked
              </h1>
              <p className="mt-2 text-xs text-[var(--silo-muted)]">
                This note resides in an isolated Private Vault with its own encryption key.
              </p>
              <button
                type="button"
                onClick={() =>
                  setPrivateVaultModal({ open: true, folder: activePrivateVaultFolder })
                }
                className="mt-5 inline-flex items-center gap-2 silo-accent-bg px-5 py-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                Unlock Private Vault
              </button>
            </div>
          </main>
        ) : activeDocId && activeDocContent ? (
          <EditorCanvas
            docId={activeDocId}
            docTitle={activeDocTitle}
            initialContent={activeDocContent}
            docTags={activeDocRecord?.tags ?? []}
            onEditorReady={(ed) => {
              editorRef.current = ed;
              setEditorInstance(ed);
              if (ed && pendingHtmlImportRef.current?.docId === activeDocId) {
                const htmlToApply = pendingHtmlImportRef.current.html;
                pendingHtmlImportRef.current = null;
                requestAnimationFrame(() => {
                  ed.commands.setContent(htmlToApply);
                });
              }
            }}
            onContentChanged={handleContentChanged}
            onNavigateWikiLink={(target) => void handleNavigateWikiLink(target)}
            onSelectDoc={(id) => void handleSelectDoc(id)}
            onOpenAttachments={() => setAttachmentsOpen(true)}
            onOpenVoiceRecorder={() => setVoiceRecorderOpen(true)}
          />
        ) : (
          <main className="flex-1 flex items-center justify-center bg-[var(--silo-canvas)]">
            <button
              type="button"
              onClick={() => void handleCreateDoc(DEFAULT_WELCOME_DOC, null)}
              className="bg-neutral-950 dark:bg-white px-5 py-2.5 text-xs font-semibold text-white dark:text-neutral-950 hover:opacity-90 cursor-pointer"
            >
              Create First Document
            </button>
          </main>
        )}
      </div>

      {/* Mobile Keyboard-Aware Formatting Bar & Floating Hide Screen Pill */}
      {!booting && (!vaultEnabled || unlocked) && activeView === 'editor' && activeDocId && activeDocContent && (
        <MobileBottomToolbar editor={editorInstance} onToggleShield={toggleEnabled} />
      )}

      <SanctuaryFocusOverlay open={focusTimerOpen} onClose={() => setFocusTimerOpen(false)} />

      <VaultModal
        open={vaultModalOpen}
        onClose={() => setVaultModalOpen(false)}
        onVaultReady={refreshUnlockedDocuments}
      />

      <PrivateVaultModal
        open={privateVaultModal.open}
        targetFolder={privateVaultModal.folder}
        onClose={() => setPrivateVaultModal({ open: false, folder: null })}
        onVaultChanged={async () => {
          await refreshUnlockedDocuments();
          setActiveView('editor');
        }}
      />

      <AuthSyncModal
        open={authSyncOpen}
        onClose={() => setAuthSyncOpen(false)}
        onOpenVaultSetup={() => {
          setAuthSyncOpen(false);
          setVaultModalOpen(true);
        }}
        onOpenConflicts={() => {
          setAuthSyncOpen(false);
          setConflictModalOpen(true);
        }}
        onOpenDevices={() => {
          setAuthSyncOpen(false);
          setActiveView('devices');
        }}
      />

      <ConflictModal open={conflictModalOpen} onClose={() => setConflictModalOpen(false)} />

      <AttachmentsPanel
        open={attachmentsOpen}
        docId={activeDocId}
        docVaultId={activeDocVaultId}
        onClose={() => setAttachmentsOpen(false)}
        onInsertImageIntoDoc={(dataUrl) => {
          editorRef.current?.chain().focus().setImage({ src: dataUrl }).run();
        }}
      />

      <VoiceRecorderModal
        open={voiceRecorderOpen}
        docId={activeDocId}
        docVaultId={activeDocVaultId}
        onClose={() => setVoiceRecorderOpen(false)}
      />

      <ExportModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        docTitle={activeDocTitle}
        pageSetup={pageSetup}
        getCurrentContent={getCurrentContent}
        onBackupRestored={refreshUnlockedDocuments}
      />

      <SecurityModelModal
        open={securityModalOpen}
        onClose={() => setSecurityModalOpen(false)}
      />

      <VersionHistoryModal
        open={versionHistoryOpen}
        docId={activeDocId}
        unlocked={unlocked}
        onClose={() => setVersionHistoryOpen(false)}
        onCreateManualSnapshot={handleCreateManualSnapshot}
        onRestoreSnapshot={handleRestoreSnapshot}
      />

      <PageSetupModal
        open={pageSetupOpen}
        value={pageSetup}
        onChange={(next) => void handlePageSetupChange(next)}
        onClose={() => setPageSetupOpen(false)}
      />

      <WordCountModal
        open={wordCountOpen}
        counts={counts}
        onClose={() => setWordCountOpen(false)}
      />

      <KeyboardShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />

      <PersonalDictModal
        open={personalDictOpen}
        onClose={() => setPersonalDictOpen(false)}
      />

      {templatePromptOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/60 p-4">
          <form
            onSubmit={(e) => void handleSubmitCustomTemplate(e)}
            className="w-full max-w-sm border border-neutral-900 dark:border-neutral-700 bg-[var(--silo-surface)] p-5 text-xs"
          >
            <h3 className="text-sm font-bold text-[var(--silo-ink)]">Save as Custom Template</h3>
            <p className="mt-1 text-[var(--silo-muted)]">
              Create a reusable template from this document&apos;s structure.
            </p>
            <input
              type="text"
              required
              autoFocus
              value={templateLabelInput}
              onChange={(e) => setTemplateLabelInput(e.target.value)}
              placeholder="Template name..."
              className="mt-3 w-full border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-[var(--silo-ink)]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTemplatePromptOpen(false)}
                className="border border-[var(--silo-border)] px-3 py-1.5 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="silo-accent-bg px-4 py-1.5 font-semibold text-white cursor-pointer"
              >
                Save Template
              </button>
            </div>
          </form>
        </div>
      )}

      <WelcomeTipsOverlay
        open={welcomeOpen && !booting && (!vaultEnabled || unlocked) && !welcomeTipsDismissed}
        onDismiss={() => {
          setWelcomeOpen(false);
          dismissWelcomeTips();
        }}
        onTryHideScreen={() => setEnabled(true)}
      />
    </div>
  );
};
