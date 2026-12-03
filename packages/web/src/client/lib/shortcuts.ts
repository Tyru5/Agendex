import { formatForDisplay } from '@tanstack/react-hotkeys';

export type ShortcutHint = {
  id: string;
  label: string;
  /** Hotkey string for formatForDisplay, or a literal key label when null. */
  hotkey: string | null;
  /** Used when hotkey is null (e.g. Escape, `/`). */
  keys?: string[];
};

export const APP_SHORTCUTS: ShortcutHint[] = [
  { id: 'search', label: 'Search Plans', hotkey: null, keys: ['/'] },
  { id: 'sidebar', label: 'Toggle Sidebar', hotkey: 'Mod+B' },
  { id: 'outline', label: 'Toggle Outline', hotkey: 'Mod+Shift+O' },
  { id: 'palette', label: 'Command Palette', hotkey: 'Mod+K' },
  { id: 'chart', label: 'Toggle Tech Chart', hotkey: 'Mod+Shift+G' },
  { id: 'comment', label: 'Submit Comment', hotkey: 'Mod+Enter' },
  {
    id: 'paths',
    label: 'Next / Previous File Path',
    hotkey: null,
    keys: ['J', 'K'],
  },
  { id: 'path-open', label: 'Open Focused Path', hotkey: null, keys: ['O'] },
  { id: 'path-copy', label: 'Copy Focused Path', hotkey: null, keys: ['Y'] },
  { id: 'escape', label: 'Close / Cancel', hotkey: null, keys: ['Esc'] },
];

export function getAppShortcuts(): ShortcutHint[] {
  return APP_SHORTCUTS;
}

/** Platform-aware key tokens for a shortcut (e.g. ["Ctrl", "B"] or ["⌘", "B"]). */
export function shortcutDisplayKeys(shortcut: ShortcutHint): string[] {
  if (shortcut.hotkey) {
    const formatted = formatForDisplay(shortcut.hotkey);
    // formatForDisplay may return "Ctrl+B" or "⌘B" depending on platform/version
    if (formatted.includes('+')) {
      return formatted.split('+').filter(Boolean);
    }
    // Mac-style glyphs are often concatenated without separators
    const macParts = formatted.match(/⌘|⇧|⌥|⌃|↵|Esc|Del|Tab|⏎|[A-Za-z0-9/]+/g);
    if (macParts && macParts.length > 1) return macParts;
    return [formatted];
  }
  return shortcut.keys ?? [];
}
