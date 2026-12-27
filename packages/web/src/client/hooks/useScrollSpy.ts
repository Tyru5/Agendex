import { useEffect, useState } from 'react';
import { getVerticalScrollContainer, isViewportScrollContainer } from '../lib/scroll-container.ts';

export function useScrollSpy(headingIds: string[]): string | null {
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    if (!headingIds.length) return;

    const firstId = headingIds[0];
    if (!firstId) return;

    const firstEl =
      document.querySelector(`[data-agendex-anchor="${firstId}"]`) ??
      document.getElementById(firstId);
    if (!firstEl) return;

    const scrollEl = getVerticalScrollContainer(firstEl);
    const observerRoot = isViewportScrollContainer(scrollEl) ? null : scrollEl;
    const searchRoot: ParentNode = observerRoot ?? document;

    // IntersectionObserver reports changes only. Keep the first heading active
    // until it leaves the top band, even if the next heading has entered it.
    const visible = new Set<Element>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target);
          else visible.delete(entry.target);
        }
        const target = elements.find((el) => visible.has(el));
        if (target) setActiveId(target.getAttribute('data-agendex-anchor') ?? target.id);
      },
      { root: observerRoot, rootMargin: '0px 0px -80% 0px', threshold: 0 },
    );

    const elements = headingIds.flatMap((id) => {
      const el =
        searchRoot.querySelector(`[data-agendex-anchor="${id}"]`) ??
        searchRoot.querySelector(`#${CSS.escape(id)}`);
      return el ? [el] : [];
    });

    for (const el of elements) observer.observe(el);

    return () => observer.disconnect();
  }, [headingIds]);

  return activeId;
}
