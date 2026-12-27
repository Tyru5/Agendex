import { useEffect, useState } from 'react';
import { getVerticalScrollContainer, isViewportScrollContainer } from '../lib/scroll-container.ts';

export function resolveHeadingTargets(root: ParentNode, headingIds: string[]): Element[] {
  // Only anchors need a scan. The browser already indexes IDs, including unrelated ones.
  const anchors = new Map<string, Element>();
  for (const el of root.querySelectorAll('[data-agendex-anchor]')) {
    const anchor = el.getAttribute('data-agendex-anchor');
    if (anchor !== null && !anchors.has(anchor)) anchors.set(anchor, el);
  }

  const doc = root.ownerDocument ?? document;
  const targets: Element[] = [];
  for (const id of headingIds) {
    let target = anchors.get(id) ?? doc.getElementById(id);
    // An earlier duplicate can be the scroll root itself or in another pane.
    if (target && (target === root || !root.contains(target))) {
      target = root.querySelector(`#${CSS.escape(id)}`);
    }
    if (target) targets.push(target);
  }
  return targets;
}

export function useScrollSpy(headingIds: string[]): string | null {
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    if (!headingIds.length) return;

    const firstId = headingIds[0];
    if (!firstId) return;

    const firstEl =
      document.querySelector(`[data-agendex-anchor="${CSS.escape(firstId)}"]`) ??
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

    const elements = resolveHeadingTargets(searchRoot, headingIds);

    for (const el of elements) observer.observe(el);

    return () => observer.disconnect();
  }, [headingIds]);

  return activeId;
}
