import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import {
  getThemeDefinition,
  isThemePreference,
  type ResolvedTheme,
  resolveThemeId,
  THEME_STORAGE_KEY,
  type ThemeDefinition,
  type ThemeId,
  type ThemePreference,
} from '../lib/themes.ts';

export type { ResolvedTheme, ThemeDefinition, ThemeId, ThemePreference };

export interface ThemeContextValue {
  /** User's stored preference: `'system'` or a specific `ThemeId`. */
  theme: ThemePreference;
  /** Resolved light/dark appearance (`'light' | 'dark'`) for dark-mode-aware components. */
  resolvedTheme: ResolvedTheme;
  /** Current OS `prefers-color-scheme` appearance, independent of the active custom theme. */
  systemTheme: ResolvedTheme;
  /** Resolved concrete theme ID (never `'system'`). */
  resolvedThemeId: ThemeId;
  /** Full metadata for the active resolved theme. */
  themeDefinition: ThemeDefinition;
  setTheme: (theme: ThemePreference) => void;
}

export const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

const MEDIA_QUERY = '(prefers-color-scheme: dark)';

function getSystemDark(): boolean {
  return window.matchMedia(MEDIA_QUERY).matches;
}

function readStoredTheme(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (isThemePreference(stored)) return stored;
  } catch {
    // Ignore storage access errors in restricted browsing contexts.
  }
  return 'system';
}

export function resolveThemeFromStorageEvent(
  event: Pick<StorageEvent, 'key' | 'newValue' | 'storageArea'>,
  expectedStorage: Storage | null,
): ThemePreference | undefined {
  if (event.storageArea !== null && event.storageArea !== expectedStorage) return undefined;
  if (event.key === null) return 'system';
  if (event.key !== THEME_STORAGE_KEY) return undefined;
  return isThemePreference(event.newValue) ? event.newValue : 'system';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(() => readStoredTheme());
  const [systemDark, setSystemDark] = useState<boolean>(() => getSystemDark());

  const setTheme = useCallback((next: ThemePreference) => {
    setThemeState(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors in restricted browsing contexts.
    }
  }, []);

  useEffect(() => {
    const mq = window.matchMedia(MEDIA_QUERY);
    const handler = () => setSystemDark(mq.matches);
    handler();
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      let expectedStorage: Storage | null = null;
      try {
        expectedStorage = localStorage;
      } catch {
        // Ignore storage access errors in restricted browsing contexts.
      }
      const next = resolveThemeFromStorageEvent(event, expectedStorage);
      if (next !== undefined) {
        setThemeState(next);
      }
    }
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const systemTheme: ResolvedTheme = systemDark ? 'dark' : 'light';
  const resolvedThemeId = useMemo(() => resolveThemeId(theme, systemDark), [theme, systemDark]);
  const themeDefinition = useMemo(() => getThemeDefinition(resolvedThemeId), [resolvedThemeId]);
  const resolvedTheme = themeDefinition.appearance;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(resolvedTheme);
    root.dataset.theme = resolvedThemeId;

    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', themeDefinition.themeColor);
    }
  }, [resolvedTheme, resolvedThemeId, themeDefinition.themeColor]);

  const value = useMemo(
    () => ({ theme, resolvedTheme, systemTheme, resolvedThemeId, themeDefinition, setTheme }),
    [theme, resolvedTheme, systemTheme, resolvedThemeId, themeDefinition, setTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
