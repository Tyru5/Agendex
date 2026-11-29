import { expect, test } from 'bun:test';
import type { Plan } from './api.ts';
import {
  createPlanDownloadFilename,
  createPlanHtmlDocument,
  createPlanMarkdownContent,
  type PlanDownloadFormat,
  printPlanPdf,
} from './plan-download.ts';

function makePlan(overrides: Partial<Plan>): Plan {
  return {
    id: 'plan-1',
    agent: 'codex-cli',
    title: 'Implementation plan',
    content: '# Plan\n\nDo the work.',
    filePath: '/workspace/Implementation plan.md',
    format: 'md',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-07-06T18:30:00.000Z',
    metadata: {},
    ...overrides,
  };
}

test('createPlanDownloadFilename replaces invalid filename characters and selects the extension', () => {
  const plan = makePlan({ title: 'Phase 1: read/write*plans?' });

  expect(createPlanDownloadFilename(plan, 'html')).toBe('Phase 1- read-write-plans.html');
});

test('createPlanDownloadFilename falls back to the file basename before the default name', () => {
  const plan = makePlan({
    title: '   ',
    filePath: '/tmp/agent plans/Source Plan.md',
  });

  expect(createPlanDownloadFilename(plan, 'md')).toBe('Source Plan.md');
});

test('createPlanDownloadFilename uses agendex-plan when title and path are empty', () => {
  const plan = makePlan({ title: '', filePath: '' });

  expect(createPlanDownloadFilename(plan, 'pdf')).toBe('agendex-plan.pdf');
});

test('createPlanDownloadFilename limits the sanitized stem to ninety characters', () => {
  const plan = makePlan({ title: 'a'.repeat(120) });

  expect(createPlanDownloadFilename(plan, 'md')).toBe(`${'a'.repeat(90)}.md`);
});

test('createPlanDownloadFilename supports every plan download format extension', () => {
  const plan = makePlan({ title: 'Format check' });
  const cases: readonly { readonly format: PlanDownloadFormat; readonly filename: string }[] = [
    { format: 'md', filename: 'Format check.md' },
    { format: 'html', filename: 'Format check.html' },
    { format: 'pdf', filename: 'Format check.pdf' },
  ];

  for (const { format, filename } of cases) {
    expect(createPlanDownloadFilename(plan, format)).toBe(filename);
  }
});

test('createPlanMarkdownContent normalizes stored plan content to LF', () => {
  const plan = makePlan({ content: 'line one\r\nline two\rline three\n' });

  expect(createPlanMarkdownContent(plan)).toBe('line one\nline two\nline three\n');
});

test('createPlanHtmlDocument escapes plan title, path, and body content', () => {
  const plan = makePlan({
    title: '<Draft & Review>',
    filePath: '/tmp/<unsafe>.md',
    content: '# <script>alert("x")</script>\nUse A & B.',
  });
  const html = createPlanHtmlDocument(plan);

  expect(html).toContain('&lt;Draft &amp; Review&gt;');
  expect(html).toContain('/tmp/&lt;unsafe&gt;.md');
  expect(html).toContain('# &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  expect(html).toContain('Use A &amp; B.');
  expect(html).not.toContain('<script>alert("x")</script>');
});

test('createPlanHtmlDocument includes readable export metadata', () => {
  const plan = makePlan({
    agent: 'claude-code',
    title: 'Metadata plan',
    filePath: '/repo/plans/metadata.md',
    updatedAt: '2026-07-06T18:30:00.000Z',
  });
  const html = createPlanHtmlDocument(plan);

  expect(html).toContain('<dt>Agent</dt>');
  expect(html).toContain('<dd>claude-code</dd>');
  expect(html).toContain('<dt>Updated</dt>');
  expect(html).toContain('2026-07-06T18:30:00.000Z');
  expect(html).toContain('<dt>Path</dt>');
  expect(html).toContain('/repo/plans/metadata.md');
});

function fakePrintDocument() {
  const written: string[] = [];
  const calls: string[] = [];
  const listeners = new Map<string, () => void>();
  const frameDocument = {
    open: () => calls.push('open'),
    write: (html: string) => written.push(html),
    close: () => calls.push('close'),
    readyState: 'complete' as DocumentReadyState,
  };
  const frameWindow = {
    addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
    focus: () => calls.push('focus'),
    print: () => calls.push('print'),
  };
  const frame = {
    style: {} as Record<string, string>,
    tabIndex: 0,
    title: '',
    attributes: {} as Record<string, string>,
    setAttribute(name: string, value: string) {
      this.attributes[name] = value;
    },
    contentWindow: frameWindow,
    contentDocument: frameDocument,
    remove: () => calls.push('remove'),
  };
  const timeouts: Array<() => void> = [];
  const doc = {
    createElement: (tag: string) => {
      expect(tag).toBe('iframe');
      return frame;
    },
    body: { appendChild: () => calls.push('append') },
    defaultView: { setTimeout: (fn: () => void) => timeouts.push(fn) },
  };
  return {
    doc: doc as unknown as Document,
    frame,
    frameDocument,
    written,
    calls,
    listeners,
    timeouts,
  };
}

const printablePlan = makePlan({ title: 'Deploy <plan> & "release"' });

test('printPlanPdf prints the plan document from a hidden iframe, not a popup', () => {
  const fake = fakePrintDocument();
  const originalOpen = globalThis.window?.open;
  printPlanPdf(printablePlan, fake.doc);

  expect(fake.calls).toEqual(['append', 'open', 'close', 'focus', 'print']);
  expect(fake.written).toHaveLength(1);
  expect(fake.written[0]).toContain('<h1>Deploy &lt;plan&gt; &amp; &quot;release&quot;</h1>');
  expect(fake.written[0]).toBe(createPlanHtmlDocument(printablePlan));
  expect(fake.frame.attributes['aria-hidden']).toBe('true');
  expect(fake.frame.style.visibility).toBe('hidden');
  expect(globalThis.window?.open).toBe(originalOpen);

  fake.listeners.get('afterprint')?.();
  fake.timeouts.forEach((fn) => fn());
  expect(fake.calls.filter((call) => call === 'remove')).toHaveLength(1);
});

test('printPlanPdf removes the frame when printing throws', () => {
  const fake = fakePrintDocument();
  fake.frame.contentWindow.print = () => {
    throw new Error('print blocked');
  };
  expect(() => printPlanPdf(printablePlan, fake.doc)).toThrow('print blocked');
  expect(fake.calls).toContain('remove');
});

test('printPlanPdf waits for the frame to load when the document is not complete yet', () => {
  const fake = fakePrintDocument();
  fake.frameDocument.readyState = 'loading';
  printPlanPdf(printablePlan, fake.doc);
  expect(fake.calls).not.toContain('print');

  fake.listeners.get('load')?.();
  expect(fake.calls.slice(-2)).toEqual(['focus', 'print']);
});
