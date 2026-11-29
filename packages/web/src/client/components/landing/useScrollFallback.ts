import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * Browsers without scroll-driven animations (Firefox) get the headline stretch
 * and the orange flood from an IntersectionObserver that adds `.in` once.
 * Returns whether the fallback is active, for the root's `is-io` class.
 */
export function useScrollFallback(rootRef: RefObject<HTMLElement | null>, motion: boolean) {
  const [active, setActive] = useState(false);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const supported =
      motion &&
      !!root &&
      'IntersectionObserver' in window &&
      !CSS.supports('animation-timeline: view()');
    setActive(supported);
    if (!supported || !root) return undefined;

    const els = Array.from(root.querySelectorAll<HTMLElement>('.stretch, .free'));
    const io = new IntersectionObserver(
      (entries, observer) =>
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          e.target.classList.add('in');
          observer.unobserve(e.target);
        }),
      { threshold: 0, rootMargin: '0px 0px -18% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => {
      io.disconnect();
      els.forEach((el) => el.classList.remove('in'));
    };
  }, [rootRef, motion]);

  return active;
}
