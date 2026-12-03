import { describe, expect, test } from 'bun:test';
import { getAppShortcuts, shortcutDisplayKeys } from './shortcuts.ts';

describe('shortcutDisplayKeys', () => {
  test('returns literal keys for search and escape', () => {
    const shortcuts = getAppShortcuts();
    const search = shortcuts.find((s) => s.id === 'search');
    const escape = shortcuts.find((s) => s.id === 'escape');
    expect(search && shortcutDisplayKeys(search)).toEqual(['/']);
    expect(escape && shortcutDisplayKeys(escape)).toEqual(['Esc']);
  });

  test('formats mod hotkeys into key tokens', () => {
    const sidebar = getAppShortcuts().find((s) => s.id === 'sidebar');
    expect(sidebar).toBeDefined();
    if (!sidebar) throw new Error('Expected the sidebar shortcut');
    const keys = shortcutDisplayKeys(sidebar);
    expect(keys.length).toBeGreaterThanOrEqual(2);
    expect(keys.at(-1)).toBe('B');
  });
});
