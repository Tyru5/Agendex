export type ResolvedTheme = 'light' | 'dark';

export type ThemeId =
  | 'light'
  | 'dark'
  | 'github-light'
  | 'catppuccin-latte'
  | 'solarized-light'
  | 'gruvbox-light'
  | 'rose-pine-dawn'
  | 'tokyo-night'
  | 'catppuccin-mocha'
  | 'dracula'
  | 'one-dark'
  | 'nord'
  | 'gruvbox-dark'
  | 'solarized-dark'
  | 'rose-pine'
  | 'monokai';

export type ThemePreference = 'system' | ThemeId;

export interface ThemeSwatches {
  bg: string;
  surface: string;
  accent: string;
  text: string;
}

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  appearance: ResolvedTheme;
  swatches: ThemeSwatches;
  themeColor: string;
}

export const THEME_STORAGE_KEY = 'agendex.theme';

export const THEMES: readonly ThemeDefinition[] = [
  // ── Light themes ──
  {
    id: 'light',
    label: 'Agendex Light',
    appearance: 'light',
    swatches: {
      bg: '#f8fafc',
      surface: '#fcfdff',
      accent: '#5532c7',
      text: '#191d28',
    },
    themeColor: '#5532c7',
  },
  {
    id: 'github-light',
    label: 'GitHub Light',
    appearance: 'light',
    swatches: {
      bg: '#ffffff',
      surface: '#f6f8fa',
      accent: '#0969da',
      text: '#1f2328',
    },
    themeColor: '#f6f8fa',
  },
  {
    id: 'catppuccin-latte',
    label: 'Catppuccin Latte',
    appearance: 'light',
    swatches: {
      bg: '#eff1f5',
      surface: '#e6e9ef',
      accent: '#8534ef',
      text: '#4c4f69',
    },
    themeColor: '#e6e9ef',
  },
  {
    id: 'solarized-light',
    label: 'Solarized Light',
    appearance: 'light',
    swatches: {
      bg: '#fdf6e3',
      surface: '#eee8d5',
      accent: '#1d6ca2',
      text: '#073642',
    },
    themeColor: '#eee8d5',
  },
  {
    id: 'gruvbox-light',
    label: 'Gruvbox Light',
    appearance: 'light',
    swatches: {
      bg: '#fbf1c7',
      surface: '#f2e5bc',
      accent: '#af3a03',
      text: '#3c3836',
    },
    themeColor: '#f2e5bc',
  },
  {
    id: 'rose-pine-dawn',
    label: 'Rosé Pine Dawn',
    appearance: 'light',
    swatches: {
      bg: '#faf4ed',
      surface: '#fffaf3',
      accent: '#ab526c',
      text: '#575279',
    },
    themeColor: '#fffaf3',
  },

  // ── Dark themes ──
  {
    id: 'dark',
    label: 'Agendex Dark',
    appearance: 'dark',
    swatches: {
      bg: '#14161e',
      surface: '#1c1f28',
      accent: '#8a7dfa',
      text: '#edf0f7',
    },
    themeColor: '#1c1f28',
  },
  {
    id: 'tokyo-night',
    label: 'Tokyo Night',
    appearance: 'dark',
    swatches: {
      bg: '#1a1b26',
      surface: '#1f2335',
      accent: '#7aa2f7',
      text: '#c0caf5',
    },
    themeColor: '#1f2335',
  },
  {
    id: 'catppuccin-mocha',
    label: 'Catppuccin Mocha',
    appearance: 'dark',
    swatches: {
      bg: '#181825',
      surface: '#1e1e2e',
      accent: '#cba6f7',
      text: '#cdd6f4',
    },
    themeColor: '#1e1e2e',
  },
  {
    id: 'dracula',
    label: 'Dracula',
    appearance: 'dark',
    swatches: {
      bg: '#21222c',
      surface: '#282a36',
      accent: '#bd93f9',
      text: '#f8f8f2',
    },
    themeColor: '#282a36',
  },
  {
    id: 'one-dark',
    label: 'One Dark',
    appearance: 'dark',
    swatches: {
      bg: '#21252b',
      surface: '#282c34',
      accent: '#61afef',
      text: '#dcdfe4',
    },
    themeColor: '#282c34',
  },
  {
    id: 'nord',
    label: 'Nord',
    appearance: 'dark',
    swatches: {
      bg: '#242933',
      surface: '#2e3440',
      accent: '#88c0d0',
      text: '#eceff4',
    },
    themeColor: '#2e3440',
  },
  {
    id: 'gruvbox-dark',
    label: 'Gruvbox Dark',
    appearance: 'dark',
    swatches: {
      bg: '#1d2021',
      surface: '#282828',
      accent: '#fabd2f',
      text: '#ebdbb2',
    },
    themeColor: '#282828',
  },
  {
    id: 'solarized-dark',
    label: 'Solarized Dark',
    appearance: 'dark',
    swatches: {
      bg: '#00212b',
      surface: '#002b36',
      accent: '#2aa198',
      text: '#eee8d5',
    },
    themeColor: '#002b36',
  },
  {
    id: 'rose-pine',
    label: 'Rosé Pine',
    appearance: 'dark',
    swatches: {
      bg: '#191724',
      surface: '#1f1d2e',
      accent: '#ebbcba',
      text: '#e0def4',
    },
    themeColor: '#1f1d2e',
  },
  {
    id: 'monokai',
    label: 'Monokai',
    appearance: 'dark',
    swatches: {
      bg: '#1e1f1c',
      surface: '#272822',
      accent: '#a6e22e',
      text: '#f8f8f2',
    },
    themeColor: '#272822',
  },
];

export const LIGHT_THEMES: readonly ThemeDefinition[] = THEMES.filter(
  (theme) => theme.appearance === 'light',
);

export const DARK_THEMES: readonly ThemeDefinition[] = THEMES.filter(
  (theme) => theme.appearance === 'dark',
);

const THEME_BY_ID = new Map<ThemeId, ThemeDefinition>(THEMES.map((theme) => [theme.id, theme]));

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && THEME_BY_ID.has(value as ThemeId);
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || isThemeId(value);
}

export function getThemeDefinition(id: ThemeId): ThemeDefinition {
  const def = THEME_BY_ID.get(id);
  if (def) return def;
  return THEMES[0] as ThemeDefinition;
}

export function resolveThemeId(preference: ThemePreference, systemDark: boolean): ThemeId {
  if (preference === 'system') {
    return systemDark ? 'dark' : 'light';
  }
  return preference;
}

export function resolveThemeAppearance(
  preference: ThemePreference,
  systemDark: boolean,
): ResolvedTheme {
  return getThemeDefinition(resolveThemeId(preference, systemDark)).appearance;
}

export function normalizeThemeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function matchesThemeSearch(theme: ThemeDefinition, query: string): boolean {
  const normalizedQuery = normalizeThemeSearchText(query.trim());
  if (!normalizedQuery) return true;
  const haystack = normalizeThemeSearchText(
    `${theme.label} ${theme.id} ${theme.id.replace(/-/g, ' ')} ${theme.appearance}`,
  );
  return haystack.includes(normalizedQuery);
}
