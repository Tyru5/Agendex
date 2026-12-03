import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../hooks/useTheme.ts';
import { ThemePickerList } from './ThemePicker.tsx';

function SunMoonIcon({ resolved }: { resolved: 'light' | 'dark' }) {
  if (resolved === 'dark') {
    return (
      <svg
        aria-hidden="true"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        strokeWidth={2}
        stroke="currentColor"
        className="w-[14px] h-[14px]"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M21.752 15.002A9.72 9.72 0 0 1 18 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 0 0 3 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 0 0 8.002-4.248 1 1 0 0 0 1-1.75Z"
        />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={2}
      stroke="currentColor"
      className="w-[14px] h-[14px]"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 3v2.25m6.364.386-1.591 1.591M21 12h-2.25m-.386 6.364-1.591-1.591M12 18.75V21m-4.773-4.227-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0Z"
      />
    </svg>
  );
}

export function ThemeToggle() {
  const { theme, resolvedTheme, themeDefinition } = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const activeLabel =
    theme === 'system' ? `System (${themeDefinition.label})` : themeDefinition.label;

  return (
    <div ref={ref} className="agendex-topbar-control relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Change theme (${activeLabel})`}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={`Theme: ${activeLabel}`}
        onClick={() => setOpen((v) => !v)}
        className="agendex-topbar-button w-[30px] h-[30px] rounded-lg border border-border cursor-pointer flex items-center justify-center"
      >
        <SunMoonIcon resolved={resolvedTheme} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Choose theme"
          className="agendex-popover agendex-popover--enter absolute top-[calc(100%+6px)] right-0 w-[224px] rounded-[10px] p-1.5 z-[100]"
        >
          <div className="px-2.5 pt-1 pb-1.5 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-tertiary">Theme</span>
            <span className="text-[11px] text-secondary truncate">{themeDefinition.label}</span>
          </div>
          <ThemePickerList maxHeightClass="max-h-[360px]" />
        </div>
      )}
    </div>
  );
}
