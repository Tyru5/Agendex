import { useEffect, useRef, useState } from 'react';

const COPIED_MS = 1400;

/** Copies `text`; shows "Copied" for 1.4s, or calls `onFailed` when the clipboard refuses. */
export function useCopy(
  text: string,
  { onCopied, onFailed }: { onCopied?: (text: string) => void; onFailed?: () => void } = {},
) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      onFailed?.();
      return;
    }
    window.clearTimeout(timer.current);
    setCopied(true);
    onCopied?.(text);
    timer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
  }

  return { copied, copy };
}
