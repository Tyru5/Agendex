import { useId, useState, type KeyboardEvent } from 'react';

/**
 * WAI-ARIA tabs: roving tabindex, arrow/Home/End keys move selection and
 * focus together, and the panel is linked to the active tab.
 */
export function useTabs<T extends string>(ids: readonly T[], initial: T) {
  const [active, setActive] = useState<T>(initial);
  const baseId = useId();
  const tabId = (id: T) => `${baseId}-tab-${id}`;
  const panelId = `${baseId}-panel`;

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const index = ids.indexOf(active);
    if (index < 0) return;
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        next = (index + 1) % ids.length;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        next = (index - 1 + ids.length) % ids.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = ids.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const nextId = ids[next];
    if (nextId === undefined) return;
    setActive(nextId);
    document.getElementById(tabId(nextId))?.focus();
  }

  function tabProps(id: T) {
    return {
      id: tabId(id),
      role: 'tab' as const,
      'aria-selected': active === id,
      'aria-controls': panelId,
      tabIndex: active === id ? 0 : -1,
      onClick: () => setActive(id),
      onKeyDown,
    };
  }

  function panelProps() {
    return { id: panelId, role: 'tabpanel' as const, 'aria-labelledby': tabId(active) };
  }

  return { active, tabProps, panelProps };
}
