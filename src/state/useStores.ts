import { create } from 'zustand';
import type { AutocorrectMode } from '../editor/autocorrect/AutocorrectPlugin';
import type { FocusScope } from '../editor/core/segmenter';
import type { PrivacyStyle } from '../editor/privacy/PrivacyPlugin';
import type { InputScriptMode } from '../editor/transliteration/TransliterationExtension';
import {
  DEFAULT_PREFERENCES,
  type DocumentPageSetup,
  type PreferencesRecord,
  type ThemeMode,
} from '../storage/db';
import type { StoragePersistenceInfo } from '../storage/persistence';

export type WorkspaceView =
  | 'home'
  | 'editor'
  | 'journal'
  | 'timeline'
  | 'capsules'
  | 'graph'
  | 'stats'
  | 'settings'
  | 'devices';

export type CloudSyncBadgeStatus =
  | 'offline'
  | 'local-only'
  | 'idle'
  | 'saving'
  | 'pending'
  | 'syncing'
  | 'synced'
  | 'failed'
  | 'conflict'
  | 'key-locked';

export interface DocumentHeading {
  id: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  pos: number;
}

export interface DocumentCounts {
  words: number;
  characters: number;
  charsNoSpaces: number;
  readingMinutes: number;
}

export interface KannadaLiveState {
  activeToken: string | null;
  from: number;
  to: number;
  candidates: string[];
  caretRect: { left: number; top: number; bottom: number } | null;
}

export interface AuthUserSummary {
  id: string;
  email: string;
}

interface PrivacyState {
  enabled: boolean;
  style: PrivacyStyle;
  revealScope: FocusScope;
  peekSentence: boolean;
  blurPx: number;
  blockExternalCopy: boolean;
  suppressScreenReader: boolean;
  fontsReady: boolean;
  fontShuffleMs: number | null;
  autocorrectMode: AutocorrectMode;
  inputScript: InputScriptMode;
  dictVersion: number;
  personalWords: string[];
  kannadaLive: KannadaLiveState;
  setEnabled: (enabled: boolean) => void;
  toggleEnabled: () => void;
  setStyle: (style: PrivacyStyle) => void;
  setRevealScope: (scope: FocusScope) => void;
  setPeekSentence: (peek: boolean) => void;
  setBlurPx: (px: number) => void;
  setBlockExternalCopy: (block: boolean) => void;
  setSuppressScreenReader: (suppress: boolean) => void;
  setFontsReady: (ready: boolean, ms?: number) => void;
  setAutocorrectMode: (mode: AutocorrectMode) => void;
  setInputScript: (script: InputScriptMode) => void;
  bumpDictVersion: () => void;
  setPersonalWords: (words: string[]) => void;
  setKannadaLive: (live: KannadaLiveState) => void;
}

export const usePrivacyStore = create<PrivacyState>((set) => ({
  enabled: false,
  style: 'scramble',
  revealScope: '1-word',
  peekSentence: false,
  blurPx: 7,
  blockExternalCopy: true,
  suppressScreenReader: false,
  fontsReady: false,
  fontShuffleMs: null,
  autocorrectMode: 'auto',
  inputScript: 'en',
  dictVersion: 0,
  personalWords: [],
  kannadaLive: {
    activeToken: null,
    from: 0,
    to: 0,
    candidates: [],
    caretRect: null,
  },
  setEnabled: (enabled) => set({ enabled }),
  toggleEnabled: () => set((s) => ({ enabled: !s.enabled })),
  setStyle: (style) => set({ style }),
  setRevealScope: (revealScope) => set({ revealScope }),
  setPeekSentence: (peekSentence) => set({ peekSentence }),
  setBlurPx: (blurPx) => set({ blurPx }),
  setBlockExternalCopy: (blockExternalCopy) => set({ blockExternalCopy }),
  setSuppressScreenReader: (suppressScreenReader) => set({ suppressScreenReader }),
  setFontsReady: (fontsReady, fontShuffleMs) =>
    set({ fontsReady, fontShuffleMs: fontShuffleMs ?? null }),
  setAutocorrectMode: (autocorrectMode) => set({ autocorrectMode }),
  setInputScript: (inputScript) => set({ inputScript }),
  bumpDictVersion: () => set((s) => ({ dictVersion: s.dictVersion + 1 })),
  setPersonalWords: (personalWords) =>
    set((s) => ({ personalWords, dictVersion: s.dictVersion + 1 })),
  setKannadaLive: (kannadaLive) => set({ kannadaLive }),
}));

interface VaultState {
  vaultEnabled: boolean;
  unlocked: boolean;
  autoLockMinutes: number;
  lockOnBackground: boolean;
  lastActivityAt: number;
  unlockedVaultIds: string[];
  setVaultEnabled: (enabled: boolean) => void;
  setUnlocked: (unlocked: boolean) => void;
  setAutoLockMinutes: (minutes: number) => void;
  setLockOnBackground: (lock: boolean) => void;
  touchActivity: () => void;
  unlockPrivateVault: (vaultId: string) => void;
  lockPrivateVault: (vaultId: string) => void;
  lockAllPrivateVaults: () => void;
}

export const useVaultStore = create<VaultState>((set) => ({
  vaultEnabled: false,
  unlocked: true,
  autoLockMinutes: 5,
  lockOnBackground: false,
  lastActivityAt: Date.now(),
  unlockedVaultIds: [],
  setVaultEnabled: (vaultEnabled) => set({ vaultEnabled }),
  setUnlocked: (unlocked) => set({ unlocked }),
  setAutoLockMinutes: (autoLockMinutes) => set({ autoLockMinutes }),
  setLockOnBackground: (lockOnBackground) => set({ lockOnBackground }),
  touchActivity: () => set({ lastActivityAt: Date.now() }),
  unlockPrivateVault: (vaultId) =>
    set((s) => ({
      unlockedVaultIds: s.unlockedVaultIds.includes(vaultId)
        ? s.unlockedVaultIds
        : [...s.unlockedVaultIds, vaultId],
    })),
  lockPrivateVault: (vaultId) =>
    set((s) => ({
      unlockedVaultIds: s.unlockedVaultIds.filter((id) => id !== vaultId),
    })),
  lockAllPrivateVaults: () => set({ unlockedVaultIds: [] }),
}));

interface SyncStoreState {
  isOnline: boolean;
  authUser: AuthUserSummary | null;
  syncStatus: CloudSyncBadgeStatus;
  lastSyncedAt: number | null;
  lastSyncError: string | null;
  pendingCount: number;
  conflictCount: number;
  keyLocked: boolean;
  deviceRevoked: boolean;
  setOnline: (online: boolean) => void;
  setAuthUser: (user: AuthUserSummary | null) => void;
  setSyncStatus: (status: CloudSyncBadgeStatus, error?: string | null) => void;
  setLastSyncedAt: (ts: number | null) => void;
  setPendingCount: (count: number) => void;
  setConflictCount: (count: number) => void;
  setKeyLocked: (locked: boolean) => void;
  setDeviceRevoked: (revoked: boolean) => void;
}

export const useSyncStore = create<SyncStoreState>((set) => ({
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  authUser: null,
  syncStatus: 'local-only',
  lastSyncedAt: null,
  lastSyncError: null,
  pendingCount: 0,
  conflictCount: 0,
  keyLocked: false,
  deviceRevoked: false,
  setOnline: (isOnline) => set({ isOnline }),
  setAuthUser: (authUser) => set({ authUser }),
  setSyncStatus: (syncStatus, lastSyncError = null) => set({ syncStatus, lastSyncError }),
  setLastSyncedAt: (lastSyncedAt) => set({ lastSyncedAt }),
  setPendingCount: (pendingCount) => set({ pendingCount }),
  setConflictCount: (conflictCount) => set({ conflictCount }),
  setKeyLocked: (keyLocked) => set({ keyLocked }),
  setDeviceRevoked: (deviceRevoked) => set({ deviceRevoked }),
}));

interface WorkspaceState {
  activeView: WorkspaceView;
  activeDocId: string | null;
  activeFolderFilter: 'all' | 'starred' | 'archive' | 'trash' | 'folder' | 'tag';
  selectedFolderId: string | null;
  selectedTagFilter: string | null;
  sidebarTab: 'docs' | 'outline' | 'links';
  saveState: 'saved' | 'saving' | 'error';
  saveError: string | null;
  sidebarOpen: boolean;
  zenMode: boolean;
  themeMode: ThemeMode;
  accentColor: string;
  darkMode: boolean;
  preferences: PreferencesRecord;
  findOpen: boolean;
  findReplaceMode: boolean;
  showRuler: boolean;
  zoom: number;
  pageSetup: DocumentPageSetup;
  counts: DocumentCounts;
  outlineHeadings: DocumentHeading[];
  storageInfo: StoragePersistenceInfo | null;
  unlockedTextIndex: Record<string, string>;
  welcomeTipsDismissed: boolean;
  safariBannerDismissed: boolean;
  focusTimerActive: boolean;
  focusDurationMin: number;
  focusRemainingSec: number;
  focusNotificationsOff: boolean;
  setActiveView: (view: WorkspaceView) => void;
  setActiveDocId: (id: string | null) => void;
  setActiveFolderFilter: (filter: 'all' | 'starred' | 'archive' | 'trash' | 'folder' | 'tag') => void;
  setSelectedFolderId: (id: string | null) => void;
  setSelectedTagFilter: (tag: string | null) => void;
  setSidebarTab: (tab: 'docs' | 'outline' | 'links') => void;
  setSaveState: (state: 'saved' | 'saving' | 'error', error?: string | null) => void;
  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  setZenMode: (zen: boolean) => void;
  setThemeMode: (mode: ThemeMode) => void;
  setAccentColor: (color: string) => void;
  setDarkMode: (dark: boolean) => void;
  toggleDarkMode: () => void;
  setPreferences: (prefs: PreferencesRecord) => void;
  setFindOpen: (open: boolean, replaceMode?: boolean) => void;
  setShowRuler: (show: boolean) => void;
  setZoom: (zoom: number) => void;
  setPageSetup: (setup: DocumentPageSetup) => void;
  setCounts: (counts: DocumentCounts) => void;
  setOutlineHeadings: (headings: DocumentHeading[]) => void;
  setStorageInfo: (info: StoragePersistenceInfo) => void;
  updateSearchIndexEntry: (docId: string, text: string) => void;
  clearSearchIndex: () => void;
  dismissWelcomeTips: () => void;
  dismissSafariBanner: () => void;
  setFocusTimer: (patch: {
    focusTimerActive?: boolean;
    focusDurationMin?: number;
    focusRemainingSec?: number;
    focusNotificationsOff?: boolean;
  }) => void;
}

const getInitialThemeMode = (): ThemeMode => {
  if (typeof window === 'undefined') return 'system';
  const saved = localStorage.getItem('silobook-theme-mode');
  if (
    saved === 'light' ||
    saved === 'dark' ||
    saved === 'system' ||
    saved === 'reading' ||
    saved === 'focus'
  ) {
    return saved;
  }
  const legacy = localStorage.getItem('silobook-theme');
  if (legacy === 'dark') return 'dark';
  if (legacy === 'light') return 'light';
  return 'system';
};

export const resolveEffectiveDark = (mode: ThemeMode): boolean => {
  if (mode === 'dark') return true;
  if (mode === 'light' || mode === 'reading' || mode === 'focus') return false;
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
};

const getInitialAccent = (): string => {
  if (typeof window === 'undefined') return '#3730A3';
  return localStorage.getItem('silobook-accent') || '#3730A3';
};

const getFlag = (key: string): boolean => {
  if (typeof window === 'undefined') return false;
  return localStorage.getItem(key) === '1';
};

const initialThemeMode = getInitialThemeMode();

export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  activeView: 'editor',
  activeDocId: null,
  activeFolderFilter: 'all',
  selectedFolderId: null,
  selectedTagFilter: null,
  sidebarTab: 'docs',
  saveState: 'saved',
  saveError: null,
  sidebarOpen: typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  zenMode: false,
  themeMode: initialThemeMode,
  accentColor: getInitialAccent(),
  darkMode: resolveEffectiveDark(initialThemeMode),
  preferences: DEFAULT_PREFERENCES,
  findOpen: false,
  findReplaceMode: false,
  showRuler: true,
  zoom: 100,
  pageSetup: { background: 'white', margins: 'normal', widthPx: 760 },
  counts: { words: 0, characters: 0, charsNoSpaces: 0, readingMinutes: 1 },
  outlineHeadings: [],
  storageInfo: null,
  unlockedTextIndex: {},
  welcomeTipsDismissed: getFlag('silobook-welcome-dismissed'),
  safariBannerDismissed: getFlag('silobook-safari-dismissed'),
  focusTimerActive: false,
  focusDurationMin: 25,
  focusRemainingSec: 25 * 60,
  focusNotificationsOff: true,
  setActiveView: (activeView) => set({ activeView }),
  setActiveDocId: (activeDocId) => set({ activeDocId }),
  setActiveFolderFilter: (activeFolderFilter) => set({ activeFolderFilter }),
  setSelectedFolderId: (selectedFolderId) => set({ selectedFolderId }),
  setSelectedTagFilter: (selectedTagFilter) => set({ selectedTagFilter }),
  setSidebarTab: (sidebarTab) => set({ sidebarTab }),
  setSaveState: (saveState, saveError = null) => set({ saveState, saveError }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  setZenMode: (zenMode) => set({ zenMode }),
  setThemeMode: (themeMode) => {
    localStorage.setItem('silobook-theme-mode', themeMode);
    const darkMode = resolveEffectiveDark(themeMode);
    localStorage.setItem('silobook-theme', darkMode ? 'dark' : 'light');
    set({ themeMode, darkMode });
  },
  setAccentColor: (accentColor) => {
    localStorage.setItem('silobook-accent', accentColor);
    set({ accentColor });
  },
  setDarkMode: (darkMode) => {
    const themeMode: ThemeMode = darkMode ? 'dark' : 'light';
    localStorage.setItem('silobook-theme-mode', themeMode);
    localStorage.setItem('silobook-theme', darkMode ? 'dark' : 'light');
    set({ darkMode, themeMode });
  },
  toggleDarkMode: () =>
    set((s) => {
      const nextDark = !s.darkMode;
      const nextMode: ThemeMode = nextDark ? 'dark' : 'light';
      localStorage.setItem('silobook-theme-mode', nextMode);
      localStorage.setItem('silobook-theme', nextDark ? 'dark' : 'light');
      return { darkMode: nextDark, themeMode: nextMode };
    }),
  setPreferences: (preferences) => set({ preferences }),
  setFindOpen: (findOpen, replaceMode) =>
    set((s) => ({
      findOpen,
      findReplaceMode: replaceMode !== undefined ? replaceMode : findOpen ? s.findReplaceMode : false,
    })),
  setShowRuler: (showRuler) => set({ showRuler }),
  setZoom: (zoom) => set({ zoom }),
  setPageSetup: (pageSetup) => set({ pageSetup }),
  setCounts: (counts) => set({ counts }),
  setOutlineHeadings: (outlineHeadings) => set({ outlineHeadings }),
  setStorageInfo: (storageInfo) => set({ storageInfo }),
  updateSearchIndexEntry: (docId, text) =>
    set((s) => ({
      unlockedTextIndex: { ...s.unlockedTextIndex, [docId]: text },
    })),
  clearSearchIndex: () => set({ unlockedTextIndex: {} }),
  dismissWelcomeTips: () => {
    localStorage.setItem('silobook-welcome-dismissed', '1');
    set({ welcomeTipsDismissed: true });
  },
  dismissSafariBanner: () => {
    localStorage.setItem('silobook-safari-dismissed', '1');
    set({ safariBannerDismissed: true });
  },
  setFocusTimer: (patch) => set((s) => ({ ...s, ...patch })),
}));
