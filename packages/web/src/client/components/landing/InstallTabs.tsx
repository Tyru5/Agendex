import { useRef } from 'react';
import { useCopy } from './useCopy.ts';
import { useTabs } from './useTabs.ts';

interface InstallOption<T extends string> {
  id: T;
  label: string;
  cmd: string;
}

/** Install commands as plain type: a row of tab words, the command, and a Copy word. */
export function InstallTabs<T extends string>({
  options,
  label,
  announce,
}: {
  options: readonly [InstallOption<T>, ...InstallOption<T>[]];
  label: string;
  announce: (message: string) => void;
}) {
  const ids = options.map((o) => o.id);
  const tabs = useTabs(ids, options[0].id);
  const active = options.find((o) => o.id === tabs.active) ?? options[0];
  const codeRef = useRef<HTMLElement>(null);
  const { copied, copy } = useCopy(active.cmd, {
    onCopied: (text) => announce(`Copied: ${text}`),
    onFailed: () => {
      const code = codeRef.current;
      const selection = window.getSelection();
      if (!code || !selection) return;
      const range = document.createRange();
      range.selectNodeContents(code);
      selection.removeAllRanges();
      selection.addRange(range);
      announce('Press Ctrl+C to copy');
    },
  });

  return (
    <>
      <div className="tabs" role="tablist" aria-label={label}>
        {options.map((option) => (
          <button key={option.id} type="button" className="word" {...tabs.tabProps(option.id)}>
            {option.label}
          </button>
        ))}
      </div>
      <div className="cmd" {...tabs.panelProps()}>
        <code ref={codeRef}>{active.cmd}</code>
        <button type="button" className="word" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </>
  );
}
