'use client';
import { createContext, useContext, useState, useLayoutEffect, useCallback } from 'react';
import { isThemeMode, themeBackgrounds, type ThemeMode } from '@/lib/utils/theme';

const colorSchemeQuery = '(prefers-color-scheme: dark)';

function getThemeMode() {
  const cookie = document.cookie.match(/(?:^|;\s*)pixb_theme=(light|dark|system)(?:;|$)/)?.[1];
  return isThemeMode(cookie) ? cookie : undefined;
}

function resolveTheme(mode: ThemeMode, prefersDark: boolean) {
  return mode === 'system' ? (prefersDark ? 'dark' : 'light') : mode;
}

export const appThemes = [
  { id: 'light', nameKey: 'light', previewColor: '#825923', previewBg: themeBackgrounds.light },
  { id: 'dark', nameKey: 'dark', previewColor: '#f2c077', previewBg: themeBackgrounds.dark },
];
type ThemeContextType = {
  themeId: 'light' | 'dark';
  themeMode: ThemeMode;
  setTheme: (id: string) => void;
  themes: typeof appThemes;
};
export const ThemeContext = createContext<ThemeContextType | undefined>(undefined);
function apply(id: keyof typeof themeBackgrounds) {
  document.documentElement.dataset.theme = id;
  document.documentElement.classList.toggle('dark', id === 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeBackgrounds[id]);
}
export function ThemeProvider({
  children,
  initialTheme,
  persist = false,
}: {
  children: React.ReactNode;
  initialTheme?: string;
  persist?: boolean;
}) {
  const fallbackMode = isThemeMode(initialTheme) ? initialTheme : 'system';
  const [themeMode, setThemeMode] = useState(fallbackMode);
  const [themeId, setThemeId] = useState(() => resolveTheme(fallbackMode, false));
  const updateTheme = useCallback((mode: ThemeMode, prefersDark: boolean) => {
    const resolved = resolveTheme(mode, prefersDark);
    setThemeMode(mode);
    setThemeId(resolved);
    apply(resolved);
  }, []);

  useLayoutEffect(() => {
    const preference = matchMedia(colorSchemeQuery);
    const syncTheme = () => updateTheme(getThemeMode() ?? fallbackMode, preference.matches);
    syncTheme();
    const followSystem = () => {
      if ((getThemeMode() ?? fallbackMode) === 'system') syncTheme();
    };
    preference.addEventListener?.('change', followSystem);
    return () => preference.removeEventListener?.('change', followSystem);
  }, [fallbackMode, updateTheme]);
  const setTheme = useCallback(
    (id: string) => {
      if (!isThemeMode(id)) return;
      updateTheme(id, matchMedia(colorSchemeQuery).matches);
      document.cookie = `pixb_theme=${id};path=/;max-age=31536000;SameSite=Lax`;
      if (persist)
        void fetch('/api/v1/user/update_theme', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ theme: id }),
        }).catch(() => {});
    },
    [persist, updateTheme],
  );
  return (
    <ThemeContext.Provider value={{ themeId, themeMode, setTheme, themes: appThemes }}>
      {children}
    </ThemeContext.Provider>
  );
}
export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('ThemeProvider is required');
  return context;
}
