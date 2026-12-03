import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ThemeGallery, ThemePickerList } from './ThemePicker.tsx';
import { ThemeProvider } from './ThemeProvider.tsx';

const originalWindow = globalThis.window;
const originalLocalStorage = globalThis.localStorage;

function withBrowserGlobals(options: { storedTheme: string | null; systemDark: boolean }) {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      matchMedia: () => ({
        matches: options.systemDark,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => options.storedTheme,
      setItem: () => {},
    },
  });
}

afterEach(() => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: originalWindow,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: originalLocalStorage,
  });
});

describe('ThemePicker components', () => {
  test('ThemePickerList displays OS systemTheme even when an opposite-polarity custom theme is active', () => {
    withBrowserGlobals({ storedTheme: 'solarized-light', systemDark: true });

    const html = renderToStaticMarkup(
      <ThemeProvider>
        <ThemePickerList />
      </ThemeProvider>,
    );

    expect(html).toContain('System ');
    expect(html).toContain('(Dark)');
    expect(html).not.toContain('(Light)');
    expect(html).toMatch(
      /<button[^>]*aria-pressed="false"[^>]*>(?:(?!<\/button>).)*System(?:(?!<\/button>).)*\(Dark\)/,
    );
    expect(html).toMatch(
      /<button[^>]*aria-pressed="true"[^>]*>(?:(?!<\/button>).)*Solarized Light/,
    );
    // Unselected/selected theme buttons rely on Tailwind hover classes, not inline background styles.
    expect(html).not.toMatch(/<button[^>]*style="[^"]*background/);
  });

  test('ThemeGallery displays OS light systemTheme when a dark custom theme is selected', () => {
    withBrowserGlobals({ storedTheme: 'dracula', systemDark: false });

    const html = renderToStaticMarkup(
      <ThemeProvider>
        <ThemeGallery />
      </ThemeProvider>,
    );

    expect(html).toContain('(Light)');
    expect(html).not.toContain('(Dark)');
    expect(html).toMatch(/checked="" value="dracula"|value="dracula"[^>]*checked=""/);
  });
});
