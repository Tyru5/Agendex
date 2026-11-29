import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { HERO_INSTALL_OPTIONS, HERO_INTENTS, HERO_INTENTS_SUMMARY } from './intent-data.ts';
import type { HeroIntent } from './intent-data.ts';
import { Ico } from './IntentType.tsx';
import { InstallTabs } from './InstallTabs.tsx';
import { landingNavClickHandler, type LandingNavHandlers } from './Toolbar.tsx';
import type { LayoutEpoch } from './useLayoutEpoch.ts';

interface IntentWord {
  key: string;
  cls: 'nm' | 'to' | 'cl';
  text: string;
  agent?: string;
}

function intentWords(intent: HeroIntent): IntentWord[] {
  return [
    // Icon + full agent name are one unit and never split across lines.
    { key: 'nm', cls: 'nm', text: intent.name, agent: intent.agent },
    { key: 'to-0', cls: 'to', text: 'intends' },
    { key: 'to-1', cls: 'to', text: 'to' },
    ...intent.clause.split(' ').map((text, i) => ({ key: `cl-${i}`, cls: 'cl' as const, text })),
  ];
}

function joinWords(words: IntentWord[]): ReactNode[] {
  return words.map((w, i) => (
    <Fragment key={w.key}>
      {i > 0 && ' '}
      <span className={`w ${w.cls}`}>
        {w.agent && <Ico agent={w.agent} />}
        {w.text}
      </span>
    </Fragment>
  ));
}

function IntentLine({ intent, on, rows }: { intent: HeroIntent; on: boolean; rows?: number[] }) {
  const words = intentWords(intent);
  const lines = rows?.map((start, r) => words.slice(start, rows[r + 1] ?? words.length));
  return (
    <p className={on ? 'intent is-on' : 'intent'} data-land={intent.land}>
      {lines
        ? lines.map((line) => (
            <span key={line[0]?.key} className="ln">
              {joinWords(line)}
            </span>
          ))
        : joinWords(words)}
      <span className="rcpt">
        {intent.land === 'main' ? (
          <>
            <span className="st">landed on main</span> · <span className="num-t">{intent.ref}</span>{' '}
            · {intent.age}
          </>
        ) : (
          <>
            <span className="st">not on main yet</span> · {intent.ref} · {intent.age}
          </>
        )}
      </span>
    </p>
  );
}

/**
 * Breaks are measured in each sentence's final state with the real face, then
 * every line becomes its own nowrap row so the weight swell never reflows it.
 * Measuring needs the flat sentence, so a relayout renders flat first.
 */
function useLockedLines(containerRef: RefObject<HTMLElement | null>, layout: LayoutEpoch) {
  const [breaks, setBreaks] = useState<number[][] | null>(null);
  const [request, setRequest] = useState(0);

  useLayoutEffect(() => {
    if (!layout.fontsOk) return;
    setBreaks(null);
    setRequest((r) => r + 1);
  }, [layout.epoch, layout.fontsOk]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!request || breaks || !container) return;
    const next = Array.from(container.querySelectorAll<HTMLElement>('.intent')).map((p) => {
      const words = Array.from(p.querySelectorAll<HTMLElement>(':scope > .w'));
      const kept = words.map((w) => w.getAttribute('style'));
      words.forEach((w) => w.removeAttribute('style'));
      const starts: number[] = [];
      let top: number | null = null;
      words.forEach((w, k) => {
        const r = w.getBoundingClientRect();
        if (top === null || r.top > top + r.height * 0.5) {
          starts.push(k);
          top = r.top;
        }
      });
      words.forEach((w, k) => {
        const style = kept[k];
        if (style) w.setAttribute('style', style);
      });
      return starts;
    });
    setBreaks(next);
  }, [containerRef, request, breaks]);

  return breaks;
}

/**
 * A CSS <time> token in milliseconds. Build minifiers rewrite `520ms` as `.52s`,
 * so the unit must be read, never assumed.
 */
export function cssTimeMs(value: string): number {
  const v = value.trim().toLowerCase();
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return 0;
  return v.endsWith('ms') ? n : v.endsWith('s') ? n * 1000 : n;
}

const WEIGHT = {
  intent: { fontWeight: '220', fontStretch: '75%' },
  landed: { fontWeight: '800', fontStretch: '100%' },
};
// One vocabulary: a hard-edged wipe writes and erases; weight alone says "landed".
const SHOWN = 'inset(0 0% 0 0%)';
const BEFORE = 'inset(0 100% 0 0%)';
const AFTER = 'inset(0 0% 0 100%)';

/**
 * Intention → receipt, one async timeline of WAAPI steps that never overlap.
 * Every step pauses with the Pause button, a hidden tab, or the hero leaving
 * the viewport. Timings come from the --hero-* tokens.
 */
function useHeroTimeline(
  sectionRef: RefObject<HTMLElement | null>,
  { motion, paused }: { motion: boolean; paused: boolean },
) {
  const control = useRef({ paused, sync: () => {} });

  useEffect(() => {
    control.current.paused = paused;
    control.current.sync();
  }, [paused]);

  useEffect(() => {
    const section = sectionRef.current;
    const clock = section?.querySelector<HTMLElement>('[data-hero-clock]');
    const container = section?.querySelector<HTMLElement>('.intents');
    if (!motion || !section || !clock || !container) return undefined;

    const ctl = control.current;
    const css = getComputedStyle(section);
    const ms = (name: string) => cssTimeMs(css.getPropertyValue(name));
    const ease = (name: string) => css.getPropertyValue(name).trim() || 'ease';
    const T = {
      in: ms('--hero-in'),
      holdIntent: ms('--hero-hold-intent'),
      land: ms('--hero-land'),
      rcpt: ms('--hero-rcpt'),
      holdLanded: ms('--hero-hold-landed'),
      out: ms('--hero-out'),
      easeIn: ease('--ease-in'),
      easeOut: ease('--ease-out'),
      easeInOut: ease('--ease-inout'),
    };
    const lines = Array.from(container.querySelectorAll<HTMLElement>('.intent'));
    const active = new Set<Animation>();
    let disposed = false;
    let halted = false;
    let hidden = document.hidden;
    let offscreen = false;

    const settle = (a: Animation) => {
      active.add(a);
      if (halted) a.pause();
      return a.finished.then(
        () => {
          try {
            a.commitStyles();
          } catch {
            // The element was re-rendered away mid-step; nothing to keep.
          }
          a.cancel();
          active.delete(a);
        },
        () => {
          active.delete(a);
        },
      );
    };
    const run = (el: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) =>
      settle(el.animate(keyframes, { fill: 'forwards', ...options }));
    const hold = (duration: number) =>
      settle(clock.animate([{ opacity: 1 }, { opacity: 1 }], { duration }));
    const sync = () => {
      const h = ctl.paused || hidden || offscreen;
      if (h === halted) return;
      halted = h;
      active.forEach((a) => (h ? a.pause() : a.play()));
    };
    ctl.sync = sync;
    sync();

    const rows = (p: HTMLElement) => {
      const ln = Array.from(p.querySelectorAll<HTMLElement>('.ln'));
      return ln.length ? ln : [p];
    };
    const rcpt = (p: HTMLElement) => p.querySelector<HTMLElement>('.rcpt');
    const clauses = (p: HTMLElement) => Array.from(p.querySelectorAll<HTMLElement>('.w.cl'));
    const show = (i: number) => lines.forEach((l, k) => l.classList.toggle('is-on', k === i));
    const reset = (p: HTMLElement) =>
      p.querySelectorAll('.w, .ln, .rcpt').forEach((el) => el.removeAttribute('style'));

    const swapTo = (p: HTMLElement) => {
      reset(p);
      clauses(p).forEach((w) => Object.assign(w.style, WEIGHT.intent));
      rows(p).forEach((l) => {
        l.style.clipPath = BEFORE;
      });
      const r = rcpt(p);
      if (r) r.style.clipPath = BEFORE;
    };
    // Write the lines in one continuous left-to-right pass, like a pen; time per line follows its width.
    const intentIn = async (p: HTMLElement) => {
      const ls = rows(p);
      const widths = ls.map((l) => Math.max(1, l.scrollWidth));
      const total = widths.reduce((x, y) => x + y, 0);
      for (let k = 0; k < ls.length && !disposed; k++) {
        const easing =
          ls.length === 1
            ? T.easeInOut
            : k === 0
              ? 'cubic-bezier(.5,0,1,1)'
              : k === ls.length - 1
                ? 'cubic-bezier(0,0,.3,1)'
                : 'linear';
        const line = ls[k];
        if (!line) continue;
        await run(line, [{ clipPath: BEFORE }, { clipPath: SHOWN }], {
          duration: Math.max(90, (T.in * (widths[k] ?? 0)) / total),
          easing,
        });
      }
    };
    const land = (p: HTMLElement) => {
      const steps: Promise<void>[] = [];
      const r = rcpt(p);
      if (r) {
        steps.push(
          run(r, [{ clipPath: BEFORE }, { clipPath: SHOWN }], {
            duration: T.rcpt,
            delay: T.land * 0.55,
            easing: T.easeOut,
          }),
        );
      }
      if (p.dataset.land === 'main') {
        clauses(p).forEach((w) =>
          steps.push(run(w, [WEIGHT.landed], { duration: T.land, easing: T.easeInOut })),
        );
      }
      return Promise.all(steps);
    };
    const out = (p: HTMLElement) => {
      const els = [...rows(p), rcpt(p)].filter((el): el is HTMLElement => !!el);
      return Promise.all(
        els.map((el) =>
          run(el, [{ clipPath: SHOWN }, { clipPath: AFTER }], {
            duration: T.out,
            easing: T.easeIn,
          }),
        ),
      );
    };

    void (async () => {
      let i = 0;
      const first = lines[0];
      if (!first) return;
      show(0);
      swapTo(first);
      await intentIn(first);
      while (!disposed) {
        const p = lines[i];
        if (!p) return;
        await hold(T.holdIntent);
        if (disposed) return;
        await land(p);
        if (disposed) return;
        await hold(T.holdLanded);
        if (disposed) return;
        await out(p);
        if (disposed) return;
        i = (i + 1) % lines.length;
        const next = lines[i];
        if (!next) return;
        swapTo(next); // swap on the collapsed frame: same task, no blank frame
        show(i);
        await intentIn(next);
      }
    })();

    const onVisibility = () => {
      hidden = document.hidden;
      sync();
    };
    const io = new IntersectionObserver(([entry]) => {
      offscreen = !entry?.isIntersecting;
      sync();
    });
    io.observe(section);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      ctl.sync = () => {};
      active.forEach((a) => a.cancel());
      active.clear();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      lines.forEach(reset);
      show(0);
    };
  }, [sectionRef, motion]);
}

export function IntentHero({
  layout,
  motion,
  ctaSlot,
  onShowLogin,
  handlers,
  announce,
}: {
  layout: LayoutEpoch;
  motion: boolean;
  ctaSlot?: ReactNode;
  onShowLogin: () => void;
  handlers: LandingNavHandlers;
  announce: (message: string) => void;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const intentsRef = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const breaks = useLockedLines(intentsRef, layout);
  useHeroTimeline(sectionRef, { motion, paused });

  return (
    <section
      ref={sectionRef}
      className="field hero"
      id="top"
      data-field="violet"
      aria-labelledby="landing-h1"
    >
      <div className="intents" aria-hidden="true" ref={intentsRef}>
        {HERO_INTENTS.map((intent, i) => (
          <IntentLine key={intent.clause} intent={intent} on={i === 0} rows={breaks?.[i]} />
        ))}
      </div>
      <span hidden data-hero-clock />
      <p className="sr-only">{HERO_INTENTS_SUMMARY}</p>

      <div className="hero-foot">
        <div>
          <h1 id="landing-h1">Agendex keeps every plan your agents write.</h1>
          <p className="lede">
            Searchable, on your machine. Free and open source. Heavy type means it landed on main.
          </p>
          <p className="meta">
            <span>Intents, plans and commits on this page are illustrative.</span>
            {motion && (
              <button
                type="button"
                className="word pause"
                aria-pressed={paused}
                onClick={() => setPaused((p) => !p)}
              >
                {paused ? 'Play' : 'Pause'}
              </button>
            )}
          </p>
        </div>
        <div className="install">
          <InstallTabs options={HERO_INSTALL_OPTIONS} label="Install for" announce={announce} />
          <p className="meta">
            {ctaSlot ?? (
              <button type="button" className="word" onClick={onShowLogin}>
                Connect a running dashboard
              </button>
            )}
            <a className="word" href="/docs" onClick={landingNavClickHandler('/docs', handlers)}>
              Read the docs
            </a>
          </p>
        </div>
      </div>
    </section>
  );
}
