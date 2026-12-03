import type { ReactNode } from 'react';
import { useTheme } from '../../hooks/useTheme.ts';
import { AgendexLogo } from '../AgendexLogo.tsx';
import { CLI_INSTALL_OPTIONS } from './data.ts';
import { InstallTabs } from './InstallTabs.tsx';
import {
  GITHUB_URL,
  LANDING_LINKS,
  landingNavClickHandler,
  type LandingNavHandlers,
} from './Toolbar.tsx';
import type { FieldName } from './useFieldStack.ts';

function ThemeWord() {
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  return (
    <button
      type="button"
      className="word"
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
    >
      {dark ? 'Light' : 'Dark'}
    </button>
  );
}

/** Mark and name on the left; sign-in, theme and Menu as plain words. Takes the colour of the field beneath. */
export function IntentHeader({
  field,
  authNode,
  menuOpen,
  onOpenMenu,
}: {
  field: FieldName;
  authNode?: ReactNode;
  menuOpen: boolean;
  onOpenMenu: () => void;
}) {
  return (
    <header className="top" data-field={field}>
      <a className="brand" href="/" aria-current="page">
        <AgendexLogo />
      </a>
      <nav aria-label="Primary">
        {authNode}
        <ThemeWord />
        <button
          type="button"
          className="word"
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          aria-controls="landing-menu"
          onClick={onOpenMenu}
        >
          Menu
        </button>
      </nav>
    </header>
  );
}

export function InstallClose({ announce }: { announce: (message: string) => void }) {
  return (
    <section className="field close" id="install" data-field="violet" aria-labelledby="h-install">
      <h2 id="h-install" className="display stretch prox">
        One command.
      </h2>
      <InstallTabs options={CLI_INSTALL_OPTIONS} label="Install with" announce={announce} />
      <p className="then">
        Then <code>agendex configure</code> to pick your agents and{' '}
        <code>agendex add-dir ~/plans</code> for your own folders. Your agents search every plan
        with <code>agendex mcp</code>, no account needed; to read them yourself, get the free{' '}
        <a href="/download">desktop app</a>. For the cloud, <code>agendex login</code>,{' '}
        <code>agendex start</code> and <code>agendex open</code>.
      </p>
    </section>
  );
}

export function SiteFooter({ handlers }: { handlers: LandingNavHandlers }) {
  return (
    <footer className="foot" data-field="ink">
      <nav aria-label="Site">
        <ul>
          <li>
            <a className="word" href="#features">
              Features
            </a>
          </li>
          <li>
            <a className="word" href="#pricing">
              Pricing
            </a>
          </li>
          {LANDING_LINKS.map((link) => (
            <li key={link.href}>
              <a
                className="word"
                href={link.href}
                onClick={landingNavClickHandler(link.href, handlers)}
              >
                {link.label}
              </a>
            </li>
          ))}
          <li>
            <a className="word" href="/terms">
              Terms
            </a>
          </li>
          <li>
            <a className="word" href="/privacy">
              Privacy
            </a>
          </li>
          <li>
            <a className="word" href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
              GitHub
            </a>
          </li>
        </ul>
      </nav>
      <p className="legal">© 2026 Agendex</p>
      <p className="crop" aria-hidden="true">
        Agendex
      </p>
    </footer>
  );
}
