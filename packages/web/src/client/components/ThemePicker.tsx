import { useState } from 'react';
import { useTheme } from '../hooks/useTheme.ts';
import {
  DARK_THEMES,
  LIGHT_THEMES,
  type ThemeDefinition,
  type ThemePreference,
} from '../lib/themes.ts';

function CheckIcon({ className = 'w-3 h-3 shrink-0' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={2.5}
      stroke="currentColor"
      className={className}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
    </svg>
  );
}

/** Compact 3-tone swatch preview for a theme row or menu item. */
export function ThemeSwatch({
  theme,
  size = 'sm',
}: {
  theme: ThemeDefinition | 'system';
  size?: 'sm' | 'md';
}) {
  const dims = size === 'md' ? 'w-5 h-5' : 'w-4 h-4';

  if (theme === 'system') {
    return (
      <span
        aria-hidden="true"
        className={`${dims} relative inline-flex shrink-0 overflow-hidden rounded-full border border-[var(--border-strong)]`}
        style={{
          background: 'linear-gradient(135deg, #f8fafc 50%, #14161e 50%)',
        }}
      >
        <span
          className="absolute inset-0 m-auto h-1.5 w-1.5 rounded-full"
          style={{ background: '#7c65f5' }}
        />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${dims} inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border`}
      style={{
        background: theme.swatches.bg,
        borderColor: 'color-mix(in oklch, var(--text) 20%, transparent)',
        boxShadow: `inset 0 0 0 2px ${theme.swatches.surface}`,
      }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: theme.swatches.accent }} />
    </span>
  );
}

interface ThemePickerListProps {
  /** Called after a theme is chosen (e.g. if the caller wants to close a popover). */
  onSelect?: (next: ThemePreference) => void;
  /** Optional max height class for the scrollable theme list. */
  maxHeightClass?: string;
}

type ThemeFilter = 'all' | 'dark' | 'light';

/**
 * Compact, grouped theme picker (System, Light, Dark) with color swatches.
 * Shared by the OSS topbar ThemeToggle and the EE account/sign-in popovers.
 */
export function ThemePickerList({
  onSelect,
  maxHeightClass = 'max-h-[340px]',
}: ThemePickerListProps) {
  const { theme, systemTheme, setTheme } = useTheme();
  const [filter, setFilter] = useState<ThemeFilter>('all');

  function choose(next: ThemePreference) {
    setTheme(next);
    onSelect?.(next);
  }

  function renderThemeOption(option: ThemeDefinition) {
    const selected = theme === option.id;
    return (
      <button
        key={option.id}
        type="button"
        aria-pressed={selected}
        onClick={() => choose(option.id)}
        className={[
          'w-full flex items-center justify-between gap-2.5 py-[6px] px-2.5 text-[12.5px] font-[inherit] rounded-[7px] border-0 cursor-pointer text-left transition-colors duration-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent)]',
          selected
            ? 'bg-hover text-text font-[550]'
            : 'bg-transparent text-secondary font-normal hover:bg-hover hover:text-text',
        ].join(' ')}
      >
        <span className="flex items-center gap-2 min-w-0">
          <ThemeSwatch theme={option} />
          <span className="truncate">{option.label}</span>
        </span>
        {selected && <CheckIcon className="w-3 h-3 shrink-0 text-[var(--accent)]" />}
      </button>
    );
  }

  const showDark = filter === 'all' || filter === 'dark';
  const showLight = filter === 'all' || filter === 'light';

  return (
    <div role="group" aria-label="Theme options">
      <div
        role="group"
        aria-label="Filter themes by appearance"
        className="mb-1.5 grid grid-cols-3 gap-0.5 rounded-[7px] border border-border bg-bg p-0.5"
      >
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'dark', label: `Dark (${DARK_THEMES.length})` },
            { id: 'light', label: `Light (${LIGHT_THEMES.length})` },
          ] as const
        ).map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(tab.id)}
              className={[
                'rounded-[5px] border-0 py-1 px-1.5 text-[11px] font-medium cursor-pointer transition-colors duration-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent)]',
                active
                  ? 'bg-[var(--surface-raised)] text-text'
                  : 'bg-transparent text-tertiary hover:bg-hover hover:text-text',
              ].join(' ')}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className={`${maxHeightClass} overflow-y-auto`}>
        {filter === 'all' && (
          <button
            type="button"
            aria-pressed={theme === 'system'}
            onClick={() => choose('system')}
            className={[
              'w-full flex items-center justify-between gap-2.5 py-[6px] px-2.5 text-[12.5px] font-[inherit] rounded-[7px] border-0 cursor-pointer text-left transition-colors duration-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent)]',
              theme === 'system'
                ? 'bg-hover text-text font-[550]'
                : 'bg-transparent text-secondary font-normal hover:bg-hover hover:text-text',
            ].join(' ')}
          >
            <span className="flex items-center gap-2 min-w-0">
              <ThemeSwatch theme="system" />
              <span className="truncate">
                System{' '}
                <span className="text-[11px] text-tertiary">
                  ({systemTheme === 'dark' ? 'Dark' : 'Light'})
                </span>
              </span>
            </span>
            {theme === 'system' && <CheckIcon className="w-3 h-3 shrink-0 text-[var(--accent)]" />}
          </button>
        )}

        {showDark && (
          <>
            {filter === 'all' && <div className="my-1.5 h-px bg-border mx-1" />}
            <div className="px-2.5 pt-0.5 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-tertiary">
              Dark
            </div>
            <div className="flex flex-col gap-0.5">{DARK_THEMES.map(renderThemeOption)}</div>
          </>
        )}

        {showLight && (
          <>
            {filter === 'all' && <div className="my-1.5 h-px bg-border mx-1" />}
            <div className="px-2.5 pt-0.5 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-tertiary">
              Light
            </div>
            <div className="flex flex-col gap-0.5">{LIGHT_THEMES.map(renderThemeOption)}</div>
          </>
        )}
      </div>
    </div>
  );
}

function ThemeMiniPreview({ theme }: { theme: ThemeDefinition | 'system' }) {
  if (theme === 'system') {
    return (
      <div
        aria-hidden="true"
        className="relative h-14 w-full overflow-hidden rounded-[8px] border border-border grid grid-cols-2"
      >
        {/* Light half */}
        <div className="p-2 flex flex-col gap-1.5" style={{ background: '#f8fafc' }}>
          <div className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: '#5532c7' }} />
            <span
              className="h-1.5 w-8 rounded-full"
              style={{ background: '#191d28', opacity: 0.7 }}
            />
          </div>
          <div
            className="h-1.5 w-full rounded-full"
            style={{ background: '#191d28', opacity: 0.16 }}
          />
          <div
            className="h-1.5 w-2/3 rounded-full"
            style={{ background: '#5532c7', opacity: 0.5 }}
          />
        </div>
        {/* Dark half */}
        <div
          className="p-2 flex flex-col gap-1.5 border-l"
          style={{ background: '#14161e', borderColor: 'rgba(255,255,255,0.08)' }}
        >
          <div className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: '#8a7dfa' }} />
            <span
              className="h-1.5 w-8 rounded-full"
              style={{ background: '#edf0f7', opacity: 0.75 }}
            />
          </div>
          <div
            className="h-1.5 w-full rounded-full"
            style={{ background: '#edf0f7', opacity: 0.18 }}
          />
          <div
            className="h-1.5 w-2/3 rounded-full"
            style={{ background: '#8a7dfa', opacity: 0.6 }}
          />
        </div>
      </div>
    );
  }

  const { bg, surface, accent, text } = theme.swatches;

  return (
    <div
      aria-hidden="true"
      className="h-14 w-full overflow-hidden rounded-[8px] border flex"
      style={{
        background: bg,
        borderColor: 'color-mix(in oklch, var(--text) 12%, transparent)',
      }}
    >
      {/* Mini sidebar */}
      <div
        className="w-[34%] h-full p-1.5 flex flex-col gap-1 border-r"
        style={{
          background: surface,
          borderColor: 'color-mix(in srgb, ' + text + ' 12%, transparent)',
        }}
      >
        <div className="h-1.5 w-3/4 rounded-full" style={{ background: accent }} />
        <div className="h-1 w-full rounded-full" style={{ background: text, opacity: 0.24 }} />
        <div className="h-1 w-4/5 rounded-full" style={{ background: text, opacity: 0.16 }} />
        <div
          className="mt-auto h-1 w-2/3 rounded-full"
          style={{ background: text, opacity: 0.18 }}
        />
      </div>
      {/* Mini reading pane */}
      <div className="flex-1 p-2 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-1">
          <div className="h-1.5 w-1/2 rounded-full" style={{ background: text, opacity: 0.85 }} />
          <span className="h-2 w-2 rounded-full shrink-0" style={{ background: accent }} />
        </div>
        <div className="h-1 w-full rounded-full" style={{ background: text, opacity: 0.22 }} />
        <div className="h-1 w-5/6 rounded-full" style={{ background: text, opacity: 0.18 }} />
        <div
          className="mt-auto h-3 w-full rounded-[4px] flex items-center px-1.5 gap-1"
          style={{ background: surface }}
        >
          <span className="h-1 w-4 rounded-full" style={{ background: accent, opacity: 0.9 }} />
          <span className="h-1 w-6 rounded-full" style={{ background: text, opacity: 0.3 }} />
        </div>
      </div>
    </div>
  );
}

/**
 * Visual card grid for browsing and selecting themes in Settings.
 */
export function ThemeGallery() {
  const { theme, systemTheme, setTheme } = useTheme();

  function renderCard(option: ThemeDefinition) {
    const selected = theme === option.id;
    return (
      <label
        key={option.id}
        className={[
          'group flex flex-col gap-2 rounded-xl border p-2.5 text-left transition-colors duration-150 cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--accent)]',
          selected
            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
            : 'border-border bg-bg hover:border-[var(--border-strong)] hover:bg-hover',
        ].join(' ')}
      >
        <input
          type="radio"
          name="agendex-theme-gallery"
          value={option.id}
          checked={selected}
          onChange={() => setTheme(option.id)}
          className="sr-only"
        />
        <ThemeMiniPreview theme={option} />
        <div className="flex items-center justify-between gap-1.5 px-0.5">
          <span className="text-[12.5px] font-medium text-text truncate">{option.label}</span>
          {selected && <CheckIcon className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" />}
        </div>
      </label>
    );
  }

  return (
    <fieldset className="m-0 border-0 p-0 space-y-5">
      <legend className="sr-only">Application theme</legend>
      {/* System auto card */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
        <label
          className={[
            'group flex flex-col gap-2 rounded-xl border p-2.5 text-left transition-colors duration-150 cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--accent)]',
            theme === 'system'
              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
              : 'border-border bg-bg hover:border-[var(--border-strong)] hover:bg-hover',
          ].join(' ')}
        >
          <input
            type="radio"
            name="agendex-theme-gallery"
            value="system"
            checked={theme === 'system'}
            onChange={() => setTheme('system')}
            className="sr-only"
          />
          <ThemeMiniPreview theme="system" />
          <div className="flex items-center justify-between gap-1.5 px-0.5">
            <span className="text-[12.5px] font-medium text-text truncate">
              System{' '}
              <span className="text-[11px] font-normal text-tertiary">
                ({systemTheme === 'dark' ? 'Dark' : 'Light'})
              </span>
            </span>
            {theme === 'system' && (
              <CheckIcon className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" />
            )}
          </div>
        </label>
      </div>

      {/* Dark themes */}
      <div>
        <div className="text-[11.5px] font-semibold uppercase tracking-wider text-tertiary mb-2.5">
          Dark
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {DARK_THEMES.map(renderCard)}
        </div>
      </div>

      {/* Light themes */}
      <div>
        <div className="text-[11.5px] font-semibold uppercase tracking-wider text-tertiary mb-2.5">
          Light
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {LIGHT_THEMES.map(renderCard)}
        </div>
      </div>
    </fieldset>
  );
}
