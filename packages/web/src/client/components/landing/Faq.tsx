import { useRef } from 'react';
import { FAQ_ITEMS } from './intent-data.ts';
import { CodeText } from './IntentType.tsx';

/**
 * Keeps one answer open. Native `<details name>` already does this; the
 * fallback covers browsers without exclusive accordions.
 */
export function closeOtherDetails<T extends { open: boolean }>(items: readonly T[], opened: T) {
  items.forEach((item) => {
    if (item !== opened && item.open) item.open = false;
  });
}

function PlusIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 10 10">
      <path d="M5 0v10M0 5h10" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

export function Faq({ onOpenChange }: { onOpenChange?: (index: number | null) => void }) {
  const items = useRef<(HTMLDetailsElement | null)[]>([]);

  return (
    <section className="field faq" id="faq" data-field="bone" aria-labelledby="h-faq">
      <h2 id="h-faq" className="display stretch">
        Questions.
      </h2>
      {FAQ_ITEMS.map((item, i) => (
        <details
          key={item.q}
          name="faq"
          ref={(el) => {
            items.current[i] = el;
          }}
          onToggle={(e) => {
            const details = e.currentTarget;
            if (details.open) {
              closeOtherDetails(
                items.current.filter((d) => !!d),
                details,
              );
              onOpenChange?.(i);
            } else if (!items.current.some((d) => d?.open)) {
              onOpenChange?.(null);
            }
          }}
        >
          <summary>
            <PlusIcon />
            <span>{item.q}</span>
          </summary>
          <p className="ans">
            <CodeText text={item.a} />
          </p>
        </details>
      ))}
    </section>
  );
}
