import { expect, test } from 'bun:test';
import { ApprovalSessions, planRevision } from './approval-sessions.ts';
import { createApprovalRoutes } from './routes/approvals.ts';
import { Hono } from 'hono';
const ownerKey = 'a'.repeat(64);
const input = {
  id: 'test-request',
  agent: 'claude-code',
  agentSessionId: 'claude-session',
  ownerKey,
  title: 'Implement auth',
  content: '# Auth\nImplement authorization',
  timeoutMs: 120000,
};
test('pending decisions are immutable, authenticated by owner at delivery, and ack idempotent', () => {
  for (const decision of ['approved', 'changes_requested', 'rejected'] as const) {
    const store = new ApprovalSessions();
    const row = store.create(input);
    expect(row.status).toBe('pending');
    expect(row.revision).toBe(planRevision(input.content));
    const feedback = decision === 'approved' ? undefined : 'Please revise auth';
    expect(store.decide(row.id, row.revision, decision, feedback).reviewedBy).toBe('local-token');
    expect(store.decide(row.id, row.revision, decision, feedback).status).toBe(decision);
    expect(() => store.decide(row.id, row.revision, 'approved', 'Different decision')).toThrow(
      'no longer pending',
    );
    expect(() => store.heartbeat(row.id, 'b'.repeat(64), row.revision)).toThrow('owner');
    expect(() => store.acknowledge(row.id, 'b'.repeat(64), row.revision)).toThrow('owner');
    const ack = store.acknowledge(row.id, ownerKey, row.revision);
    expect(ack.status).toBe(decision);
    expect(store.acknowledge(row.id, ownerKey, row.revision).acknowledgedAt).toBe(
      ack.acknowledgedAt,
    );
    expect(() => store.cancel(row.id)).toThrow('already acknowledged');
  }
});
test('edited revisions can never consume approval', () => {
  const store = new ApprovalSessions();
  const row = store.create(input);
  expect(() => store.decide(row.id, 'wrong', 'approved', undefined)).toThrow('revision');
  store.decide(row.id, row.revision, 'approved', undefined);
  expect(store.heartbeat(row.id, ownerKey, planRevision('edited plan')).status).toBe('superseded');
  expect(() => store.acknowledge(row.id, ownerKey, row.revision)).toThrow('No live decision');
});
test('changes at final ack invalidate granted decision', () => {
  const store = new ApprovalSessions();
  const row = store.create(input);
  store.decide(row.id, row.revision, 'approved', undefined);
  expect(() => store.acknowledge(row.id, ownerKey, 'edited')).toThrow('Revision changed');
  expect(store.list()[0]?.status).toBe('superseded');
});
test('timeout and killed owner disconnect revoke pending and undelivered grants', () => {
  for (const status of ['pending', 'approved']) {
    let now = 100;
    const store = new ApprovalSessions(() => now);
    const row = store.create(input);
    if (status === 'approved') store.decide(row.id, row.revision, status, undefined);
    now += 60000;
    expect(store.heartbeat(row.id, ownerKey, row.revision).status).toBe('disconnected');
    expect(() => store.acknowledge(row.id, ownerKey, row.revision)).toThrow('No live decision');
  }
  let now = 100;
  const store = new ApprovalSessions(() => now);
  const row = store.create({ ...input, timeoutMs: 1000 });
  now += 1000;
  expect(store.heartbeat(row.id, ownerKey, row.revision).status).toBe('expired');
});
test('duplicate creation cannot claim another owner/session/revision and never recreates terminal session', () => {
  const store = new ApprovalSessions();
  const row = store.create(input);
  expect(store.create(input).id).toBe(row.id);
  expect(() => store.create({ ...input, ownerKey: 'b'.repeat(64) })).toThrow('owner');
  expect(() => store.create({ ...input, agentSessionId: 'other' })).toThrow('another request');
  expect(() => store.create({ ...input, content: 'other' })).toThrow('another request');
  store.cancel(row.id, ownerKey);
  expect(store.create(input).status).toBe('cancelled');
  expect(() => store.decide(row.id, row.revision, 'approved', undefined)).toThrow(
    'no longer pending',
  );
});
test('invalid inputs, required feedback, and bounded queue', () => {
  const store = new ApprovalSessions();
  expect(() => store.create({ ...input, content: '' })).toThrow('Invalid');
  expect(() => store.create({ ...input, timeoutMs: 3600001 })).toThrow('Invalid');
  const row = store.create(input);
  expect(() => store.decide(row.id, row.revision, 'changes_requested', '')).toThrow('Feedback');
  expect(() => store.decide(row.id, row.revision, 'hacked', undefined)).toThrow('Invalid');
  for (let i = 1; i < 200; i++) store.create({ ...input, id: `request-${i}` });
  expect(() => store.create({ ...input, id: 'full' })).toThrow('full');
  expect(JSON.stringify(store.list())).not.toContain(ownerKey);
});
test('API authentication protects reviewer decision, list and owner routes', async () => {
  const store = new ApprovalSessions();
  const row = store.create(input);
  const app = new Hono();
  // Import auth without creating a token in the developer's config.
  const previous = process.env.AGENDEX_TOKEN;
  process.env.AGENDEX_TOKEN = 'local-test';
  const auth = await import('./auth.ts').finally(() => {
    if (previous === undefined) delete process.env.AGENDEX_TOKEN;
    else process.env.AGENDEX_TOKEN = previous;
  });
  app.use('/api/*', auth.authMiddleware);
  app.route('/api/v1', createApprovalRoutes(store));
  expect((await app.request('/api/v1/review-sessions')).status).toBe(401);
  const conditional = await app.request('/api/v1/review-sessions', {
    headers: { 'If-None-Match': '*' },
  });
  expect(conditional.status).toBe(401);
  expect(conditional.headers.has('etag')).toBe(false);
  expect(
    (
      await app.request(`/api/v1/review-sessions/${row.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ revision: row.revision, decision: 'approved' }),
      })
    ).status,
  ).toBe(401);
  expect(store.list()[0]?.status).toBe('pending');
  const res = await app.request(`/api/v1/review-sessions/${row.id}/decision`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${auth.AUTH_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision: row.revision, decision: 'approved' }),
  });
  expect(res.status).toBe(200);
  expect((await res.json()).status).toBe('approved');
});

test('only unchanged public reviews revalidate, including after an owner heartbeat', async () => {
  let now = 100;
  const store = new ApprovalSessions(() => now);
  const app = createApprovalRoutes(store);
  const row = store.create(input);
  const first = await app.request('/review-sessions');
  expect(await first.json()).toEqual({ sessions: [row] });
  const etag = first.headers.get('etag');
  if (!etag) throw new Error('missing review validator');
  const headers = { 'If-None-Match': etag };
  now++;
  store.heartbeat(row.id, ownerKey, row.revision);
  const same = await app.request('/review-sessions', { headers });
  expect(same.status).toBe(304);
  expect(same.headers.get('etag')).toBe(etag);
  expect(same.headers.get('cache-control')).toBe('private, no-store');
  expect(same.headers.get('access-control-expose-headers')).toBe('ETag');
  expect(await same.text()).toBe('');

  const decided = store.decide(row.id, row.revision, 'rejected', 'Revise auth');
  const changed = await app.request('/review-sessions', { headers });
  expect(changed.status).toBe(200);
  expect(await changed.json()).toEqual({ sessions: [decided] });
  const verdict = changed.headers.get('etag');
  if (!verdict) throw new Error('missing decision validator');
  expect(verdict).not.toBe(etag);
  headers['If-None-Match'] = verdict;
  const ack = store.acknowledge(row.id, ownerKey, row.revision);
  expect(await (await app.request('/review-sessions', { headers })).json()).toEqual({
    sessions: [ack],
  });
  const restarted = await createApprovalRoutes().request('/review-sessions', { headers });
  expect(await restarted.json()).toEqual({ sessions: [] });
});

test('conditional reads still sweep expired, disconnected and retained sessions', async () => {
  let now = 0;
  const store = new ApprovalSessions(() => now);
  const app = createApprovalRoutes(store);
  const older = store.create(input);
  now++;
  const newer = store.create({ ...input, id: 'second', timeoutMs: 1000 });
  const headers = new Headers();
  async function read() {
    const response = await app.request('/review-sessions', { headers });
    expect(response.status).toBe(200);
    const etag = response.headers.get('etag');
    if (!etag) throw new Error('missing review validator');
    headers.set('If-None-Match', etag);
    return (await response.json()).sessions;
  }
  expect(await read()).toEqual([newer, older]);
  now = newer.expiresAt;
  expect(await read()).toEqual([{ ...newer, status: 'expired' }, older]);
  now = 60_000;
  expect((await read())[1].status).toBe('disconnected');
  now = older.expiresAt + 3_600_001;
  expect(await read()).toEqual([]);
});

test('retained history makes room while undelivered decisions keep capacity', () => {
  for (const terminal of ['acknowledged', 'cancelled', 'superseded', 'expired', 'disconnected']) {
    let now = 0;
    const store = new ApprovalSessions(() => now);
    for (let i = 0; i < 200; i++) {
      const row = store.create({ ...input, id: `request-${i}` });
      store.decide(row.id, row.revision, 'approved', undefined);
    }
    expect(() => store.create({ ...input, id: 'full' })).toThrow('full');
    const row = store.list().find((session) => session.id === 'request-0');
    if (!row) throw new Error('Missing capacity fixture');
    if (terminal === 'acknowledged') store.acknowledge(row.id, ownerKey, row.revision);
    if (terminal === 'cancelled') store.cancel(row.id, ownerKey);
    if (terminal === 'superseded') store.heartbeat(row.id, ownerKey, 'edited');
    if (terminal === 'expired') now = 120000;
    if (terminal === 'disconnected') now = 60000;
    expect(store.create({ ...input, id: 'next' }).status).toBe('pending');
    expect(store.list()).toHaveLength(200);
    expect(store.list().some((session) => session.id === row.id)).toBe(false);
  }
});
