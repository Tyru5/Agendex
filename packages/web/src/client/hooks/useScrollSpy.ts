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

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

        if (visible.length > 0 && visible[0]) {
          const target = visible[0].target;
          setActiveId(target.getAttribute('data-agendex-anchor') ?? target.id);
        }
      },
      { root: observerRoot, rootMargin: '0px 0px -80% 0px', threshold: 0 },
    );

    const elements = resolveHeadingTargets(searchRoot, headingIds);

    for (const el of elements) observer.observe(el);

    return () => observer.disconnect();
  }, [headingIds]);

  return activeId;
}
