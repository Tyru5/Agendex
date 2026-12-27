import { expect, test } from 'bun:test';
import { extractTechnologies } from './tech-extract.ts';
import { buildTechGraph } from './tech-graph.ts';

function installs(...groups: string[]) {
  return extractTechnologies(groups.map((group) => `~~~sh\nnpm i ${group}\n~~~`).join('\n\n'));
}

test('15 visible nodes keep single-paragraph co-occurrences ahead of known relations', () => {
  const packages = Array.from({ length: 14 }, (_, i) => `pkg-${i}`);
  const techs = installs('react vite', ...packages);
  const graph = buildTechGraph(
    techs.map((t) => (t.canonical === 'pkg-0' ? { ...t, confidence: 0.4 } : t)),
  );
  expect(graph.nodes).toHaveLength(15);
  expect(graph.edges.map((e) => [e.id, e.data?.weight])).toEqual([['cooccur-React-Vite', 1]]);
});

test('large graphs use distinct shared paragraphs and keep known links to one-off packages', () => {
  const packages = Array.from({ length: 12 }, (_, i) => `pkg-${i}`);
  const techs = installs(
    `next next.js react vite typescript ${packages.join(' ')}`,
    'react vite',
    'typescript',
  );
  const graph = buildTechGraph(techs);
  expect(graph.nodes).toHaveLength(16);
  expect(graph.edges.map((e) => [e.id, e.data?.weight])).toEqual([
    ['cooccur-React-Vite', 2],
    ['known-React-TypeScript', 1],
    ['known-Next.js-React', 1],
    ['known-Next.js-TypeScript', 1],
    ['known-TypeScript-Vite', 1],
  ]);
});
