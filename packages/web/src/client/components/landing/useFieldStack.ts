import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { LANDING_ANCHORS } from './intent-data.ts';

export type FieldName = 'violet' | 'bone' | 'ink' | 'orange';

export interface GoToOptions {
  focus?: boolean;
  push?: boolean;
  instant?: boolean;
  /** Focus this element inside the target instead of the target itself. */
  focusSel?: string | null;
}

export type GoTo = (hash: string, options?: GoToOptions) => boolean;

function isFieldName(value: string | undefined): value is FieldName {
  return value === 'violet' || value === 'bone' || value === 'ink' || value === 'orange';
}

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Sections are sticky colour fields that rise over each other. A sticky field
 * no longer sits where the document says, so anchors and focus are scrolled to
 * each element's natural (unstuck) position. The fixed header takes the colour
 * of the field beneath it.
 */
export function useFieldStack(
  rootRef: RefObject<HTMLElement | null>,
  { stacked, epoch }: { stacked: boolean; epoch: number },
) {
  const [headerField, setHeaderField] = useState<FieldName>('violet');
  const tops = useRef<number[]>([]);
  const stackedRef = useRef(stacked);
  stackedRef.current = stacked;

  const parts = useCallback(() => {
    const root = rootRef.current;
    const main = root?.querySelector('main');
    const header = root?.querySelector<HTMLElement>('header');
    if (!root || !main || !header) return null;
    const fields = Array.from(main.children).filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el.classList.contains('field'),
    );
    return { main, header, fields };
  }, [rootRef]);

  const measure = useCallback(() => {
    const p = parts();
    if (!p) return;
    let y = p.main.offsetTop;
    tops.current = p.fields.map((field, k) => {
      const top = y;
      y += field.offsetHeight;
      field.style.zIndex = String(k + 1);
      field.style.setProperty(
        '--stick',
        `${Math.min(0, window.innerHeight - field.offsetHeight)}px`,
      );
      return top;
    });
  }, [parts]);

  const paintHeader = useCallback(() => {
    const p = parts();
    if (!p) return;
    const y = p.header.offsetHeight + 2;
    const hit = document
      .elementsFromPoint(window.innerWidth / 2, y)
      .find((n) => !p.header.contains(n) && n.closest('[data-field]'));
    const field = hit?.closest<HTMLElement>('[data-field]');
    if (!field || field.matches('dialog')) return;
    const name = field.dataset.field;
    if (isFieldName(name)) setHeaderField(name);
  }, [parts]);

  const naturalTop = useCallback(
    (el: Element) => {
      const p = parts();
      const field = el.closest('main > .field');
      const index = p && field ? p.fields.indexOf(field as HTMLElement) : -1;
      const top = tops.current[index];
      if (!field || top === undefined) return el.getBoundingClientRect().top + window.scrollY;
      return top + (el.getBoundingClientRect().top - field.getBoundingClientRect().top);
    },
    [parts],
  );

  const goTo = useCallback<GoTo>(
    (hash, { focus = true, push = true, instant = false, focusSel = null } = {}) => {
      const target = document.getElementById(hash.slice(1));
      const p = parts();
      if (!target || !p) return false;
      const y = stackedRef.current
        ? naturalTop(target)
        : target.getBoundingClientRect().top + window.scrollY;
      const offset = target.matches('main > .field, main') ? 0 : p.header.offsetHeight + 16;
      window.scrollTo({
        top: Math.max(0, y - offset),
        behavior: instant || prefersReducedMotion() ? 'auto' : 'smooth',
      });
      if (push) history.pushState(null, '', hash);
      if (focus) {
        const el = (focusSel ? target.querySelector<HTMLElement>(focusSel) : null) ?? target;
        if (el === target && !target.matches('a, button, [tabindex]')) {
          target.setAttribute('tabindex', '-1');
        }
        el.focus({ preventScroll: true });
      }
      return true;
    },
    [parts, naturalTop],
  );

  useLayoutEffect(() => {
    measure();
    paintHeader();
  }, [measure, paintHeader, epoch, stacked]);

  useEffect(() => {
    const root = rootRef.current;
    const p = parts();
    if (!root || !p) return undefined;

    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        paintHeader();
      });
    };
    const relayout = () => {
      measure();
      paintHeader();
    };
    // Fields grow when a FAQ opens or text reflows, which moves every sticky offset.
    const resizeObserver = new ResizeObserver(relayout);
    p.fields.forEach((field) => resizeObserver.observe(field));

    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href^="#"]');
      if (!a || a.closest('dialog') || a.getAttribute('href') === '#') return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      goTo(a.getAttribute('href') ?? '', {
        focusSel: a.hasAttribute('data-install') ? '[role="tab"][aria-selected="true"]' : null,
      });
    };
    const onPopState = () => {
      if (window.location.hash) {
        goTo(window.location.hash, { push: false, focus: false, instant: true });
      }
    };
    // A focused control can sit under a field that has risen over it.
    const onFocusIn = (e: FocusEvent) => {
      const el = e.target as HTMLElement | null;
      if (!stackedRef.current || !el?.closest || el.closest('header, dialog') || el === p.main) {
        return;
      }
      requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        const x = Math.min(window.innerWidth - 1, Math.max(0, r.left + 4));
        const hit = document.elementFromPoint(x, r.top + r.height / 2);
        const covered = !hit || !(el.contains(hit) || hit.contains(el));
        if (covered || r.top < p.header.offsetHeight) {
          window.scrollTo({ top: Math.max(0, naturalTop(el) - window.innerHeight / 3) });
        }
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', relayout);
    window.addEventListener('popstate', onPopState);
    root.addEventListener('click', onClick);
    root.addEventListener('focusin', onFocusIn);
    return () => {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', relayout);
      window.removeEventListener('popstate', onPopState);
      root.removeEventListener('click', onClick);
      root.removeEventListener('focusin', onFocusIn);
    };
  }, [rootRef, parts, measure, paintHeader, goTo, naturalTop]);

  return { headerField, goTo, paintHeader };
}

/**
 * Deep links land on their section once layout is final: immediately, then
 * again when the display face arrives, unless the visitor already scrolled.
 */
export function useInitialHashScroll(goTo: GoTo, fontsOk: boolean) {
  const userScrolled = useRef(false);

  useEffect(() => {
    const mark = () => {
      userScrolled.current = true;
    };
    window.addEventListener('wheel', mark, { passive: true, once: true });
    window.addEventListener('touchstart', mark, { passive: true, once: true });
    window.addEventListener('keydown', mark, { once: true });
    return () => {
      window.removeEventListener('wheel', mark);
      window.removeEventListener('touchstart', mark);
      window.removeEventListener('keydown', mark);
    };
  }, []);

  useEffect(() => {
    const hash = window.location.hash;
    if (!(LANDING_ANCHORS as readonly string[]).includes(hash) || userScrolled.current) return;
    goTo(hash, { push: false, focus: false, instant: true });
  }, [goTo, fontsOk]);
}
