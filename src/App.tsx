import { useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { WorkspacePage } from './pages/WorkspacePage';
import { resolveEffectiveDark, useSyncStore, useWorkspaceStore } from './state/useStores';
import { getPreferences } from './storage/db';

function darkenHex(hex: string, amount = 0.14): string {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#312e81';
  const r = Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * (1 - amount)));
  const g = Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * (1 - amount)));
  const b = Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * (1 - amount)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function hexToSoftRgba(hex: string, alpha = 0.12): string {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return `rgba(55, 48, 163, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export default function App() {
  const { themeMode, accentColor, darkMode, setPreferences, setThemeMode, setAccentColor } =
    useWorkspaceStore();
  const { setOnline } = useSyncStore();

  const [pwaNeedRefresh, setPwaNeedRefresh] = useState(false);
  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  // Load persisted preferences on startup
  useEffect(() => {
    void getPreferences()
      .then((prefs) => {
        setPreferences(prefs);
        if (!localStorage.getItem('silobook-theme-mode')) {
          setThemeMode(prefs.themeMode);
        }
        if (!localStorage.getItem('silobook-accent') && prefs.accentColor) {
          setAccentColor(prefs.accentColor);
        }
      })
      .catch(() => {});
  }, [setAccentColor, setPreferences, setThemeMode]);

  // Apply theme classes & accent custom properties
  useEffect(() => {
    const root = document.documentElement;
    const effectiveDark = resolveEffectiveDark(themeMode) || (themeMode === 'dark' ? true : darkMode && themeMode !== 'light' && themeMode !== 'reading' && themeMode !== 'focus');
    root.classList.toggle('dark', effectiveDark);
    root.classList.toggle('theme-reading', themeMode === 'reading');
    root.classList.toggle('theme-focus', themeMode === 'focus');
  }, [themeMode, darkMode]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--silo-accent', accentColor);
    root.style.setProperty('--silo-accent-hover', darkenHex(accentColor));
    root.style.setProperty('--silo-accent-soft', hexToSoftRgba(accentColor));
  }, [accentColor]);

  // Listen to OS color scheme changes when in 'system' mode
  useEffect(() => {
    if (themeMode !== 'system' || typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      useWorkspaceStore.setState({ darkMode: mq.matches });
    };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [themeMode]);

  // Online / Offline state listeners
  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [setOnline]);

  useEffect(() => {
    document.title = 'silo-book — Your world, your words.';
  }, []);

  useEffect(() => {
    try {
      const updateSW = registerSW({
        onNeedRefresh() {
          setPwaNeedRefresh(true);
        },
        onOfflineReady() {
          // App shell precached for offline launch
        },
      });
      updateSWRef.current = updateSW;
    } catch {
      // Ignore in environments without Service Worker support
    }
  }, []);

  return (
    <WorkspacePage
      pwaNeedRefresh={pwaNeedRefresh}
      onDismissPwaRefresh={() => setPwaNeedRefresh(false)}
      onTriggerPwaRefresh={() => void updateSWRef.current?.(true)}
    />
  );
}
