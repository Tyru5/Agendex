import { expect, mock, test } from 'bun:test';
import { resolveHeadingTargets } from './useScrollSpy.ts';

test('resolves targets in outline order with one scoped scan and first-match anchor priority', () => {
  const element = (id: string, anchor: string | null = null) =>
    ({
      id,
      getAttribute: (name: string) => (name === 'data-agendex-anchor' ? anchor : null),
    }) as Element;
  const special = '3:part["one"]';
  const first = element(special);
  const anchor = element('other', 'label');
  const anchors = [anchor, element('', 'label')];
  const elements = [element('label'), first, element(special), ...anchors];
  const scan = mock(() => anchors);
  const root = {
    ownerDocument: { getElementById: (id: string) => elements.find((el) => el.id === id) ?? null },
    contains: (el: Element) => elements.includes(el),
    querySelectorAll: scan,
  } as unknown as ParentNode;

  const targets = resolveHeadingTargets(root, ['label', 'missing', special, 'other', special]);

  expect(scan).toHaveBeenCalledTimes(1);
  expect(targets).toHaveLength(4);
  expect(targets[0]).toBe(anchor);
  expect(targets[1]).toBe(first);
  expect(targets[2]).toBe(anchor);
  expect(targets[3]).toBe(first);
});
