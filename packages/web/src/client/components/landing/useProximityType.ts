import { useEffect, type RefObject } from 'react';

const RADIUS = 150;

/**
 * `.prox` headlines thicken and widen letter by letter under a mouse pointer.
 * Each headline is split into per-character spans only while the pointer is
 * near it. React may replace a split headline's text (the price does), so a
 * split is trusted only while its spans are still attached.
 */
export function useProximityType(rootRef: RefObject<HTMLElement | null>, enabled: boolean) {
  useEffect(() => {
    const root = rootRef.current;
    if (!enabled || !root) return undefined;

    const els = Array.from(root.querySelectorAll<HTMLElement>('.prox'));
    const splits = new Map<HTMLElement, HTMLSpanElement[]>();
    const visible = new Set<HTMLElement>();

    const unsplit = (el: HTMLElement) => {
      const chars = splits.get(el);
      if (!chars) return;
      splits.delete(el);
      if (chars[0]?.parentNode === el) el.textContent = chars.map((c) => c.textContent).join('');
    };
    const split = (el: HTMLElement): HTMLSpanElement[] => {
      const existing = splits.get(el);
      if (existing && existing[0]?.parentNode === el) return existing;
      const text = el.textContent ?? '';
      el.textContent = '';
      const chars = Array.from(text, (c) => {
        const span = document.createElement('span');
        span.textContent = c;
        el.append(span);
        return span;
      });
      splits.set(el, chars);
      return chars;
    };

    const io = new IntersectionObserver((entries) =>
      entries.forEach((e) => {
        const el = e.target as HTMLElement;
        if (e.isIntersecting) visible.add(el);
        else {
          visible.delete(el);
          unsplit(el);
        }
      }),
    );
    els.forEach((el) => io.observe(el));

    let px = -1e4;
    let py = -1e4;
    let raf = 0;
    const frame = () => {
      raf = 0;
      visible.forEach((el) => {
        const b = el.getBoundingClientRect();
        const far =
          px < b.left - RADIUS ||
          px > b.right + RADIUS ||
          py < b.top - RADIUS ||
          py > b.bottom + RADIUS;
        if (far) {
          unsplit(el);
          return;
        }
        split(el).forEach((c) => {
          const r = c.getBoundingClientRect();
          const d = Math.hypot(r.left + r.width / 2 - px, r.top + r.height / 2 - py);
          const f = Math.max(0, 1 - d / RADIUS);
          c.style.fontWeight = f > 0 ? String(Math.round(790 + 10 * f)) : '';
          c.style.fontStretch = f > 0 ? `${(92 + 8 * f).toFixed(1)}%` : '';
        });
      });
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      px = e.clientX;
      py = e.clientY;
      if (!raf) raf = requestAnimationFrame(frame);
    };
    const onLeave = () => {
      px = -1e4;
      py = -1e4;
      els.forEach(unsplit);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', onLeave);

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
      els.forEach(unsplit);
    };
  }, [rootRef, enabled]);
}
