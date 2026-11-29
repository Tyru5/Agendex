import { Fragment, useLayoutEffect, useRef, type RefObject } from 'react';
import { ADD_DEMO, SEARCH_DEMO, TRACE_DEMO, agentName } from './intent-data.ts';
import { AgendexIco, Ico, Words } from './IntentType.tsx';
import type { LayoutEpoch } from './useLayoutEpoch.ts';

/**
 * Demo text animates from a light weight to a heavy one. Breaks are measured
 * in the final state with the real face, then locked (a `.brk` unit starts a
 * new line and the block stops wrapping) so the swell never reflows a line.
 */
function useFrozenLines(sectionRef: RefObject<HTMLElement | null>, layout: LayoutEpoch) {
  useLayoutEffect(() => {
    const section = sectionRef.current;
    if (!layout.fontsOk || !section) return;
    const els = Array.from(section.querySelectorAll<HTMLElement>('[data-freeze]'));
    const hosts = [
      ...new Set(els.map((el) => el.closest<HTMLElement>('[data-demo]')).filter((h) => !!h)),
    ];
    const saved = hosts.map((h) => h.className);
    hosts.forEach((h) => {
      h.classList.remove('pre', 'typing');
      h.classList.add('measure');
    });
    els.forEach((el) => {
      el.querySelectorAll('.brk').forEach((u) => u.classList.remove('brk'));
      el.style.whiteSpace = '';
    });
    const plans = els.map((el) => {
      const units = Array.from(el.querySelectorAll<HTMLElement>('.w')).filter(
        (u) => !u.parentElement?.closest('.w'),
      );
      const breaks: HTMLElement[] = [];
      let prev: DOMRect | null = null;
      units.forEach((u) => {
        const r = u.getBoundingClientRect();
        if (prev && r.top > prev.top + prev.height * 0.5) breaks.push(u);
        if (!prev || r.top > prev.top + prev.height * 0.5) prev = r;
      });
      return { el, breaks };
    });
    plans.forEach(({ el, breaks }) => {
      breaks.forEach((u) => u.classList.add('brk'));
      el.style.whiteSpace = 'nowrap';
    });
    hosts.forEach((h, k) => {
      h.className = `${saved[k] ?? ''} measure`;
    });
    void section.offsetWidth;
    hosts.forEach((h) => h.classList.remove('measure'));
  }, [sectionRef, layout.epoch, layout.fontsOk]);
}

/** Each demo starts armed (`.pre`) and plays once when it scrolls into view. */
function useDemoPlayback(sectionRef: RefObject<HTMLElement | null>, motion: boolean) {
  useLayoutEffect(() => {
    const section = sectionRef.current;
    if (!motion || !section || !('IntersectionObserver' in window)) return undefined;
    const demos = Array.from(section.querySelectorAll<HTMLElement>('[data-demo]'));
    const timers = new Set<number>();
    const later = (fn: () => void, delay: number) => {
      const t = window.setTimeout(() => {
        timers.delete(t);
        fn();
      }, delay);
      timers.add(t);
    };
    const play = (demo: HTMLElement) => {
      const ghost = demo.querySelector('.ghost');
      const live = demo.querySelector('.live');
      if (demo.dataset.demo !== 'add' || !ghost || !live) {
        demo.classList.remove('pre');
        return;
      }
      const full = ghost.textContent ?? '';
      let k = 0;
      demo.classList.add('typing');
      const tick = () => {
        k += 1;
        live.textContent = full.slice(0, k);
        if (k < full.length) later(tick, 34);
        else
          later(() => {
            demo.classList.remove('typing', 'pre');
            live.textContent = '';
          }, 260);
      };
      tick();
    };

    demos.forEach((d) => d.classList.add('pre'));
    const io = new IntersectionObserver(
      (entries, observer) =>
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          observer.unobserve(e.target);
          play(e.target as HTMLElement);
        }),
      { threshold: 0.45 },
    );
    demos.forEach((d) => io.observe(d));
    return () => {
      io.disconnect();
      timers.forEach((t) => window.clearTimeout(t));
      demos.forEach((d) => {
        d.classList.remove('pre', 'typing');
        const live = d.querySelector('.live');
        if (live) live.textContent = '';
      });
    };
  }, [sectionRef, motion]);
}

export function VerbDemos({ layout, motion }: { layout: LayoutEpoch; motion: boolean }) {
  const sectionRef = useRef<HTMLElement>(null);
  useFrozenLines(sectionRef, layout);
  useDemoPlayback(sectionRef, motion);

  return (
    <section
      ref={sectionRef}
      className="field verbs"
      id="features"
      data-field="bone"
      aria-labelledby="h-features"
    >
      <h2 id="h-features" className="sr-only">
        What Agendex does
      </h2>

      <div className="band">
        <h3 className="verb stretch prox">Search.</h3>
        <div className="demo-row">
          <div className="demo search" data-demo="search">
            <p className="query">
              <span className="sr-only">Query: </span>
              {SEARCH_DEMO.query}
            </p>
            <p className="passage" data-freeze>
              {SEARCH_DEMO.passage.map((segment, i) =>
                'hit' in segment ? (
                  // The passage is fixed copy; segment order never changes.
                  // oxlint-disable-next-line react/no-array-index-key
                  <mark key={i} className="hit w">
                    {segment.hit}
                  </mark>
                ) : (
                  // oxlint-disable-next-line react/no-array-index-key
                  <Words key={i} text={segment.text} />
                ),
              )}
            </p>
            <p className="src">{SEARCH_DEMO.source}</p>
          </div>
          <div className="gloss">
            <p>Titles, content, paths, agents and workspaces. Quoted phrases work.</p>
          </div>
        </div>
      </div>

      <div className="band">
        <h3 className="verb stretch prox">Trace.</h3>
        <div className="demo-row">
          <div className="demo trace" data-demo="trace">
            <p className="step" data-freeze>
              <Words text={TRACE_DEMO.step} />
            </p>
            <ol className="commits" aria-label="Commits for this step">
              {TRACE_DEMO.commits.map((c) => (
                <li key={c.ref} className={`c c-${c.land}`} data-freeze>
                  <span className="num-t w">{c.ref}</span> <Words text={c.label} />
                </li>
              ))}
            </ol>
          </div>
          <div className="gloss">
            <p>
              Receipts show the commits that touched the files a plan mentions, and whether they
              reached main.
            </p>
            <p className="eg">
              <code>agendex why api/middleware/rate-limit.ts</code> lists the plans that mention a
              file.
            </p>
          </div>
        </div>
      </div>

      <div className="band">
        <h3 className="verb stretch prox">Ask.</h3>
        <div className="demo-row">
          <div className="demo ask" data-demo="ask">
            <p className="q" data-freeze>
              <span className="nb w">
                <Ico agent="codex-cli" />
                <span className="spk">Codex:</span>
              </span>{' '}
              <Words text="Has anyone planned rate limiting?" />
            </p>
            <p className="a" data-freeze>
              <span className="nb w">
                <AgendexIco />
                <span className="spk">Agendex:</span>
              </span>{' '}
              <Words text="rate-limit-rollout.md, by" />{' '}
              <span className="nb w">
                <Ico agent="claude-code" />
                Claude Code.
              </span>
            </p>
          </div>
          <div className="gloss">
            <p>
              A read-only MCP server lets your agents search past plans before they write a new one.
            </p>
            <p className="eg">
              <code>claude mcp add agendex -- agendex mcp</code>
            </p>
          </div>
        </div>
      </div>

      <div className="band">
        <h3 className="verb stretch prox">Add.</h3>
        <div className="demo-row">
          <div className="demo add" data-demo="add">
            <p className="typed">
              <code className="tw">
                <span className="ghost">{ADD_DEMO.command}</span>
                <span className="live" aria-hidden="true" />
              </code>
            </p>
            <p className="index-line" data-freeze>
              {ADD_DEMO.agents.map((agent) => (
                <Fragment key={agent}>
                  <span className="nb w">
                    <Ico agent={agent} />
                    {agentName(agent)}
                  </span>{' '}
                </Fragment>
              ))}
              <span className="newdir w">{ADD_DEMO.dir}</span>
            </p>
          </div>
          <div className="gloss">
            <p>
              Point it at any folder of Markdown plans. It joins the index next to everything else.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
