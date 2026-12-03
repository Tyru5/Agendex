import { useEffect, useRef, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { AgendexLogo } from '../AgendexLogo.tsx';
import { MENU_ITEMS } from './intent-data.ts';
import { GITHUB_URL, landingNavClickHandler, type LandingNavHandlers } from './Toolbar.tsx';
import type { GoTo } from './useFieldStack.ts';

const itemStyle = (i: number) => ({ '--i': i }) as CSSProperties;

/** Full-screen type menu. Every link here is also in the footer, so nothing depends on it. */
export function MenuDialog({
  open,
  onClose,
  goTo,
  handlers,
  authNode,
}: {
  open: boolean;
  onClose: () => void;
  goTo: GoTo;
  handlers: LandingNavHandlers;
  authNode?: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      dialog.querySelector<HTMLElement>('nav a')?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Close synchronously: while the modal is open everything behind it is inert and cannot take focus.
  function dismiss(returnFocus: boolean) {
    dialogRef.current?.close();
    onClose();
    if (returnFocus) opener.current?.focus();
    opener.current = null;
  }

  function follow(href: string) {
    const route = landingNavClickHandler(href, handlers);
    return (e: MouseEvent<HTMLAnchorElement>) => {
      dismiss(false);
      if (href.startsWith('#')) {
        e.preventDefault();
        goTo(href, { focus: true });
        return;
      }
      route?.(e);
    };
  }

  return (
    <dialog
      ref={dialogRef}
      className="menu"
      id="landing-menu"
      data-field="ink"
      aria-label="Menu"
      onCancel={(e) => {
        e.preventDefault();
        dismiss(true);
      }}
    >
      <div className="menu-head">
        <a className="brand" href="/" aria-current="page">
          <AgendexLogo />
        </a>
        <button type="button" className="word" onClick={() => dismiss(true)}>
          Close
        </button>
      </div>
      <nav aria-label="Menu">
        <ul>
          {MENU_ITEMS.map((item, i) => (
            <li key={item.href} style={itemStyle(i)}>
              <a href={item.href} onClick={follow(item.href)}>
                {item.label}
              </a>
              {item.desc && <span className="desc">{item.desc}</span>}
            </li>
          ))}
          <li style={itemStyle(MENU_ITEMS.length)}>
            <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
              GitHub
            </a>
            <span className="desc">The full source.</span>
          </li>
          {authNode && (
            <li style={itemStyle(MENU_ITEMS.length + 1)}>
              {authNode}
              <span className="desc">macOS and Windows.</span>
            </li>
          )}
        </ul>
      </nav>
    </dialog>
  );
}
