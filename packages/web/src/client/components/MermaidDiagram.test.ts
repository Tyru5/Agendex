import { expect, test } from 'bun:test';
import { localPlanReadSource } from '../lib/plan-read-context.tsx';
import { releaseFlowchart, takeFlowchart } from './MermaidDiagram.tsx';

const request = {
  source: { ...localPlanReadSource },
  definition: 'flowchart TD\nA --> B',
  theme: 'light',
} as const;
const diagram = { id: 'example', svg: '<svg id="example"/>', diagramType: 'flowchart-v2' };

test('each detached SVG can be claimed only once, for this session, source text and theme', () => {
  releaseFlowchart(request, diagram);
  expect(takeFlowchart({ ...request, source: { ...request.source } })).toBeUndefined();
  expect(takeFlowchart({ ...request, theme: 'dark' })).toBeUndefined();
  expect(takeFlowchart({ ...request, definition: 'flowchart TD\nA --> C' })).toBeUndefined();
  expect(takeFlowchart(request)?.svg).toBe(diagram.svg);
  expect(takeFlowchart(request)).toBeUndefined();
});

test('public, pending, dynamic and oversized renders are not retained', () => {
  for (const input of [
    { ...request, source: null },
    { ...request, source: { ...request.source, scope: 'cloud:pending' } },
    { ...request, definition: 'gantt\ntodayMarker stroke-width:5px' },
    { ...request, definition: 'flowchart TD\nA e1@--> B\ne1@{ animate: true }' },
    { ...request, definition: 'graph LR\nA@{ img: "example.png" }' },
    { ...request, definition: 'graph LR\nA --> B\nclick B callback' },
  ]) {
    releaseFlowchart(input, diagram);
    expect(takeFlowchart(input)).toBeUndefined();
  }
  releaseFlowchart(request, { ...diagram, svg: 'x'.repeat(128 * 1024) });
  expect(takeFlowchart(request)).toBeUndefined();
});

test('only the eight most recently detached flowcharts remain available', () => {
  const inputs = Array.from({ length: 9 }, (_, i) => ({
    ...request,
    definition: `graph LR\nA --> B${i}`,
  }));
  inputs.forEach((input, i) => releaseFlowchart(input, { ...diagram, id: String(i) }));
  expect(inputs.map((input) => takeFlowchart(input)?.id)).toEqual([
    undefined,
    '1',
    '2',
    '3',
    '4',
    '5',
    '6',
    '7',
    '8',
  ]);
});
