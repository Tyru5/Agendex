import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveThemeFromStorageEvent } from '../components/ThemeProvider.tsx';
import {
  DARK_THEMES,
  getThemeDefinition,
  isThemeId,
  isThemePreference,
  LIGHT_THEMES,
  matchesThemeSearch,
  resolveThemeAppearance,
  resolveThemeId,
  THEME_STORAGE_KEY,
  THEMES,
} from './themes.ts';

const repoRoot = join(import.meta.dir, '..', '..', '..', '..', '..');

const REQUIRED_CUSTOM_THEME_TOKENS = [
  '--bg',
  '--surface',
  '--surface-raised',
  '--text',
  '--secondary',
  '--tertiary',
  '--accent',
  '--accent-contrast',
  '--primary-rgb',
  '--success',
  '--warning',
  '--danger',
  '--info',
  '--code-bg',
  '--code-fg',
  '--code-comment',
  '--code-keyword',
  '--code-string',
  '--code-number',
  '--code-title',
  '--code-builtin',
  '--code-variable',
] as const;

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    throw new Error(`Expected 6-digit hex color, got "${hex}"`);
  }
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [rawR, rawG, rawB] = parseHexColor(hex);
  const toLinear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(rawR) + 0.7152 * toLinear(rawG) + 0.0722 * toLinear(rawB);
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractInlineThemeScript(html: string): string {
  const match = html.match(/<script>([\s\S]*?)<\/script>/);
  const body = match?.[1];
  if (!body) throw new Error('Could not find inline theme-init <script> in index.html');
  return body;
}

function extractThemeMapKeys(script: string, mapName: 'LIGHT' | 'DARK'): string[] {
  const match = script.match(new RegExp(`var\\s+${mapName}\\s*=\\s*\\{([\\s\\S]*?)\\};`));
  const body = match?.[1];
  if (!body) throw new Error(`Could not find var ${mapName} = {...} in pre-paint script`);
  const keys: string[] = [];
  for (const entry of body.matchAll(/(?:'([^']+)'|([a-zA-Z0-9_-]+))\s*:\s*1/g)) {
    const key = entry[1] ?? entry[2];
    if (key) keys.push(key);
  }
  return keys.sort();
}

function runPrePaintScript(
  script: string,
  options: { stored?: string | null; throwOnStorage?: boolean; systemDark: boolean },
) {
  const classes = new Set<string>();
  const dataset: Record<string, string> = {};
  const fakeWindow = {
    matchMedia: () => ({ matches: options.systemDark }),
  };
  const fakeDocument = {
    documentElement: {
      classList: {
        add: (cls: string) => classes.add(cls),
      },
      dataset,
    },
  };
  const fakeLocalStorage = {
    getItem: () => {
      if (options.throwOnStorage) throw new Error('SecurityError');
      return options.stored ?? null;
    },
  };

  const fn = new Function('window', 'document', 'localStorage', script);
  fn(fakeWindow, fakeDocument, fakeLocalStorage);
  return { classes: Array.from(classes), theme: dataset.theme };
}

function parseCustomThemeBlocks(css: string): Map<string, Map<string, string>> {
  const blocks = new Map<string, Map<string, string>>();
  const blockRegex = /:root\[data-theme='([^']+)'\]\s*\{([\s\S]*?)\n\}/g;
  for (const match of css.matchAll(blockRegex)) {
    const id = match[1];
    const body = match[2];
    if (!id || !body) continue;
    const props = new Map<string, string>();
    for (const propMatch of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
      const name = propMatch[1];
      const value = propMatch[2];
      if (name && value) props.set(name, value.trim());
    }
    blocks.set(id, props);
  }
  return blocks;
}

describe('theme catalog and resolution', () => {
  test('every theme has a unique id and belongs to light or dark', () => {
    const ids = THEMES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(LIGHT_THEMES.length + DARK_THEMES.length).toBe(THEMES.length);
    expect(LIGHT_THEMES.every((t) => t.appearance === 'light')).toBe(true);
    expect(DARK_THEMES.every((t) => t.appearance === 'dark')).toBe(true);
  });

  test('resolves system preference from OS dark mode and preserves named themes', () => {
    expect(resolveThemeId('system', false)).toBe('light');
    expect(resolveThemeId('system', true)).toBe('dark');
    expect(resolveThemeAppearance('system', false)).toBe('light');
    expect(resolveThemeAppearance('system', true)).toBe('dark');

    expect(resolveThemeId('tokyo-night', false)).toBe('tokyo-night');
    expect(resolveThemeAppearance('tokyo-night', false)).toBe('dark');

    expect(resolveThemeId('solarized-light', true)).toBe('solarized-light');
    expect(resolveThemeAppearance('solarized-light', true)).toBe('light');
  });

  test('validates theme IDs and rejects unknown or legacy invalid values', () => {
    expect(isThemePreference('system')).toBe(true);
    expect(isThemePreference('light')).toBe(true);
    expect(isThemePreference('dark')).toBe(true);
    expect(isThemePreference('catppuccin-mocha')).toBe(true);
    expect(isThemeId('system')).toBe(false);
    expect(isThemePreference('nonexistent-theme')).toBe(false);
    expect(isThemePreference(null)).toBe(false);
    expect(isThemePreference(undefined)).toBe(false);
    expect(getThemeDefinition('dracula').label).toBe('Dracula');
  });

  test('matches ASCII queries against accented theme labels and hyphenated IDs', () => {
    const rosePine = getThemeDefinition('rose-pine');
    const rosePineDawn = getThemeDefinition('rose-pine-dawn');
    const tokyoNight = getThemeDefinition('tokyo-night');

    expect(matchesThemeSearch(rosePine, 'rose pine')).toBe(true);
    expect(matchesThemeSearch(rosePine, 'Rosé')).toBe(true);
    expect(matchesThemeSearch(rosePineDawn, 'rose pine dawn')).toBe(true);
    expect(matchesThemeSearch(tokyoNight, 'tokyo-night')).toBe(true);
    expect(matchesThemeSearch(tokyoNight, 'tokyo night')).toBe(true);
    expect(matchesThemeSearch(tokyoNight, 'light')).toBe(false);
    expect(matchesThemeSearch(tokyoNight, 'nonexistent')).toBe(false);
  });
});

describe('cross-tab storage event resolution', () => {
  test('resets to system on localStorage.clear() and ignores unrelated or sessionStorage events', () => {
    const fakeLocal = {} as Storage;
    const fakeSession = {} as Storage;

    expect(
      resolveThemeFromStorageEvent(
        { key: null, newValue: null, storageArea: fakeLocal },
        fakeLocal,
      ),
    ).toBe('system');

    expect(
      resolveThemeFromStorageEvent(
        { key: THEME_STORAGE_KEY, newValue: 'dracula', storageArea: fakeLocal },
        fakeLocal,
      ),
    ).toBe('dracula');

    expect(
      resolveThemeFromStorageEvent(
        { key: THEME_STORAGE_KEY, newValue: 'invalid-id', storageArea: fakeLocal },
        fakeLocal,
      ),
    ).toBe('system');

    expect(
      resolveThemeFromStorageEvent(
        { key: 'agendex_token', newValue: 'abc', storageArea: fakeLocal },
        fakeLocal,
      ),
    ).toBeUndefined();

    expect(
      resolveThemeFromStorageEvent(
        { key: THEME_STORAGE_KEY, newValue: 'dracula', storageArea: fakeSession },
        fakeLocal,
      ),
    ).toBeUndefined();
  });
});

describe('pre-paint theme-init scripts', () => {
  const eeInitScript = readFileSync(join(repoRoot, 'packages/ee/public/theme-init.js'), 'utf8');
  const ossIndexHtml = readFileSync(join(repoRoot, 'packages/app/src/client/index.html'), 'utf8');
  const ossInitScript = extractInlineThemeScript(ossIndexHtml);

  const expectedLightIds = LIGHT_THEMES.map((t) => t.id).sort();
  const expectedDarkIds = DARK_THEMES.map((t) => t.id).sort();

  test('LIGHT and DARK maps have exact two-way key parity with THEMES', () => {
    for (const script of [eeInitScript, ossInitScript]) {
      expect(extractThemeMapKeys(script, 'LIGHT')).toEqual(expectedLightIds);
      expect(extractThemeMapKeys(script, 'DARK')).toEqual(expectedDarkIds);
    }
  });

  test('executes pre-paint scripts for explicit themes, system mode, prototype keys, and storage errors', () => {
    for (const script of [eeInitScript, ossInitScript]) {
      expect(runPrePaintScript(script, { stored: 'dracula', systemDark: false })).toEqual({
        classes: ['dark'],
        theme: 'dracula',
      });
      expect(runPrePaintScript(script, { stored: 'solarized-light', systemDark: true })).toEqual({
        classes: ['light'],
        theme: 'solarized-light',
      });
      expect(runPrePaintScript(script, { stored: 'system', systemDark: true })).toEqual({
        classes: ['dark'],
        theme: 'dark',
      });
      expect(runPrePaintScript(script, { stored: null, systemDark: false })).toEqual({
        classes: ['light'],
        theme: 'light',
      });
      expect(runPrePaintScript(script, { stored: 'unknown-theme', systemDark: true })).toEqual({
        classes: ['dark'],
        theme: 'dark',
      });
      expect(runPrePaintScript(script, { stored: 'toString', systemDark: false })).toEqual({
        classes: ['light'],
        theme: 'light',
      });
      expect(runPrePaintScript(script, { throwOnStorage: true, systemDark: true })).toEqual({
        classes: ['dark'],
        theme: 'dark',
      });
    }
  });
});

describe('CSS theme definitions and contrast contract', () => {
  const css = readFileSync(join(repoRoot, 'packages/web/src/client/index.css'), 'utf8');
  const blocks = parseCustomThemeBlocks(css);
  const customThemes = THEMES.filter((t) => t.id !== 'light' && t.id !== 'dark');

  test('every custom theme has a CSS block with all required tokens, RGB parity, and swatch parity', () => {
    expect(Array.from(blocks.keys()).sort()).toEqual(customThemes.map((t) => t.id).sort());

    for (const theme of customThemes) {
      const props = blocks.get(theme.id);
      expect(props).toBeDefined();
      if (!props) continue;

      for (const token of REQUIRED_CUSTOM_THEME_TOKENS) {
        expect(props.has(token)).toBe(true);
      }

      const accentHex = props.get('--accent') ?? '';
      const [r, g, b] = parseHexColor(accentHex);
      expect(props.get('--primary-rgb')).toBe(`${r}, ${g}, ${b}`);

      expect(props.get('--bg')).toBe(theme.swatches.bg);
      expect(props.get('--surface')).toBe(theme.swatches.surface);
      expect(props.get('--accent')).toBe(theme.swatches.accent);
      expect(props.get('--text')).toBe(theme.swatches.text);
    }
  });

  test('every custom theme meets WCAG contrast thresholds across UI, status, and code tokens', () => {
    for (const theme of customThemes) {
      const props = blocks.get(theme.id);
      if (!props) continue;

      const bg = props.get('--bg') ?? '';
      const surface = props.get('--surface') ?? '';
      const codeBg = props.get('--code-bg') ?? '';
      const accent = props.get('--accent') ?? '';
      const accentContrast = props.get('--accent-contrast') ?? '';

      for (const token of [
        '--text',
        '--secondary',
        '--accent',
        '--success',
        '--warning',
        '--danger',
        '--info',
      ]) {
        const value = props.get(token) ?? '';
        expect(contrastRatio(value, bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(value, surface)).toBeGreaterThanOrEqual(4.5);
      }

      const tertiary = props.get('--tertiary') ?? '';
      expect(contrastRatio(tertiary, bg)).toBeGreaterThanOrEqual(3.5);
      expect(contrastRatio(tertiary, surface)).toBeGreaterThanOrEqual(3.5);

      expect(contrastRatio(accentContrast, accent)).toBeGreaterThanOrEqual(4.5);

      for (const token of [
        '--code-fg',
        '--code-keyword',
        '--code-string',
        '--code-number',
        '--code-title',
        '--code-builtin',
        '--code-variable',
      ]) {
        const value = props.get(token) ?? '';
        expect(contrastRatio(value, codeBg)).toBeGreaterThanOrEqual(4.5);
      }

      const codeComment = props.get('--code-comment') ?? '';
      expect(contrastRatio(codeComment, codeBg)).toBeGreaterThanOrEqual(3.0);
    }
  });
});
