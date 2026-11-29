import { Fragment, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { INDEXED_AGENTS, INDEXED_AGENTS_TAIL } from './intent-data.ts';
import { Ico } from './IntentType.tsx';

const KEY_STEP: Record<string, (i: number, n: number) => number> = {
  ArrowRight: (i, n) => (i + 1) % n,
  ArrowDown: (i, n) => (i + 1) % n,
  ArrowLeft: (i, n) => (i - 1 + n) % n,
  ArrowUp: (i, n) => (i - 1 + n) % n,
  Home: () => 0,
  End: (_, n) => n - 1,
};

/** The 22 agents as one paragraph; hovering or focusing a name sets its plan folder on the line below. */
export function AgentRoll() {
  const [shown, setShown] = useState<number | null>(null);
  const [tabStop, setTabStop] = useState(0);
  const rollRef = useRef<HTMLDivElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const outRef = useRef<HTMLSpanElement>(null);
  const shownAgent = shown === null ? undefined : INDEXED_AGENTS[shown];

  // The folder line sets in from slightly below each time it changes.
  useLayoutEffect(() => {
    const out = outRef.current;
    if (shown === null || !out) return;
    out.classList.add('swap');
    void out.offsetWidth;
    out.classList.remove('swap');
  }, [shown]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const i = buttons.current.indexOf(e.target as HTMLButtonElement);
    const step = KEY_STEP[e.key];
    if (i < 0 || !step) return;
    e.preventDefault();
    const next = step(i, INDEXED_AGENTS.length);
    setTabStop(next);
    buttons.current[next]?.focus();
  }

  return (
    <section className="field sources" data-field="ink" aria-labelledby="h-sources">
      <h2 id="h-sources">
        <span className="num stretch prox">22</span>{' '}
        <span className="num-cap">agents indexed the moment they write a plan.</span>
      </h2>
      {/* Focus lives on the roving buttons inside; the toolbar itself is never a tab stop. */}
      {/* oxlint-disable-next-line jsx-a11y/interactive-supports-focus */}
      <div
        ref={rollRef}
        className="roll"
        role="toolbar"
        aria-label="Agents Agendex reads. Use arrow keys to see each plan folder."
        onKeyDown={onKeyDown}
        onMouseLeave={() => {
          if (!rollRef.current?.contains(document.activeElement)) setShown(null);
        }}
        onBlur={(e) => {
          if (!rollRef.current?.contains(e.relatedTarget as Node | null)) setShown(null);
        }}
      >
        {INDEXED_AGENTS.map((agent, i) => (
          <Fragment key={agent.id}>
            {i > 0 && ' '}
            <button
              ref={(el) => {
                buttons.current[i] = el;
              }}
              type="button"
              className={shown === i ? 'ag on' : 'ag'}
              tabIndex={i === tabStop ? 0 : -1}
              onMouseEnter={() => setShown(i)}
              onFocus={() => {
                setTabStop(i);
                setShown(i);
              }}
              onClick={() => setShown(i)}
            >
              <Ico agent={agent.id} />
              <span className="nm-r" data-n={agent.name}>
                <span>{agent.name}</span>
              </span>
              <span className="sr-only">, reads {agent.folder}</span>
            </button>
          </Fragment>
        ))}
        <span className="rest">{INDEXED_AGENTS_TAIL}</span>{' '}
        <span className="end">and any folder you point it at.</span>
      </div>
      <p className="folder" aria-hidden="true">
        <span ref={outRef} className="f-out">
          {shownAgent ? (
            <>
              <b>{shownAgent.name}</b> <code>{shownAgent.folder}</code>
            </>
          ) : (
            'Each agent keeps its plans in a folder of its own.'
          )}
        </span>
      </p>
      <p className="after">
        Pick which ones Agendex reads with <code>agendex configure</code>. It never moves a file.
      </p>
    </section>
  );
}
