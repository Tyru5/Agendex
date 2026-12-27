import { expect, test } from 'bun:test';
import { buildPlanOutline } from './extract-headings.ts';

const plan = { title: '', filePath: 'notes.txt', format: 'txt' };

test('recognizes each heading marker on its own, including inside containers', () => {
  for (const [content, level] of [
    ['> 1. >###\tRésumé', 3],
    ['> - Résumé\r>   -\t \r\n\r\nText', 2],
    ['Résumé\n=', 1],
  ] as const) {
    const outline = buildPlanOutline({ ...plan, content });
    expect(outline.entries).toEqual([{ id: 'résumé', text: 'Résumé', level, source: 'heading' }]);
  }
});

test('a standalone bold label still creates an outline entry and an anchor', () => {
  const outline = buildPlanOutline({ ...plan, content: '**Scope:**' });
  expect(outline.entries).toEqual([{ id: 'scope', text: 'Scope', level: 2, source: 'bold_label' }]);
  expect(outline.renderContent).toBe('<div data-agendex-anchor="scope"></div>\n**Scope:**');
});

test('a headingless checklist keeps the fallback and mode-specific whitespace', () => {
  const content = '  - [ ] Read\r\n- [x] Write  ';
  const plain = buildPlanOutline({ ...plan, content });
  expect(plain.entries).toEqual([
    { id: 'plan-top', text: 'notes.txt', level: 1, source: 'fallback_root' },
  ]);
  expect(plain.renderMode).toBe('plain');
  expect(plain.renderContent).toBe('  - [ ] Read\n- [x] Write  ');
  const markdown = buildPlanOutline({ ...plan, content, format: 'md' });
  expect(markdown.entries).toEqual(plain.entries);
  expect(markdown.renderMode).toBe('markdown');
  expect(markdown.renderContent).toBe(plain.renderContent.trim());
});
