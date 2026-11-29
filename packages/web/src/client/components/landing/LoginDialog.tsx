import { useEffect, useRef, type FormEvent, type MouseEvent } from 'react';

export const TOKEN_REQUIRED_ERROR = 'Paste the token printed by the Agendex CLI before connecting.';

export function validateToken(raw: string): { token: string } | { error: string } {
  const token = raw.trim();
  return token ? { token } : { error: TOKEN_REQUIRED_ERROR };
}

/**
 * Token sign-in as a full-bleed colour field. A modal `<dialog>` keeps focus
 * inside; closing returns focus to whatever opened it.
 */
export function LoginDialog({
  open,
  token,
  error,
  onTokenChange,
  onError,
  onConnect,
  onClose,
}: {
  open: boolean;
  token: string;
  error: string;
  onTokenChange: (value: string) => void;
  onError: (message: string) => void;
  /** Receives the trimmed token. */
  onConnect: (token: string) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      inputRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
      opener.current?.focus();
      opener.current = null;
    }
  }, [open]);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const result = validateToken(token);
    if ('error' in result) {
      onError(result.error);
      inputRef.current?.focus();
      return;
    }
    onConnect(result.token);
  }

  // Clicks on the dialog element itself but outside its box land on the backdrop.
  function onDialogClick(e: MouseEvent<HTMLDialogElement>) {
    const dialog = e.currentTarget;
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    const outside =
      e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right;
    if (outside) onClose();
  }

  return (
    // Backdrop click is a pointer shortcut; Esc (the dialog's cancel event) is the keyboard path.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events
    <dialog
      ref={dialogRef}
      className="login"
      data-field="bone"
      aria-labelledby="login-h"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={onDialogClick}
    >
      <form noValidate onSubmit={submit}>
        <h2 id="login-h">Connect to Agendex.</h2>
        <p className="intro">
          Paste the auth token printed by the local Agendex CLI. The token stays in this browser.
        </p>
        <label htmlFor="landing-token">CLI auth token</label>
        <input
          ref={inputRef}
          id="landing-token"
          name="token"
          type="text"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          placeholder="agx_..."
          value={token}
          onChange={(e) => onTokenChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby="landing-token-hint landing-token-err"
        />
        <p className="hint" id="landing-token-hint">
          Run <code>agendex login</code> or start the local server to print a fresh token.
        </p>
        <p className="err" id="landing-token-err" role="alert">
          {error}
        </p>
        <div className="actions">
          <button type="submit" className="cta">
            Connect dashboard
          </button>
          <button type="button" className="word" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
