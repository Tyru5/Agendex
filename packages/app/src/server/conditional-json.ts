import { createHash } from 'node:crypto';
import type { Context } from 'hono';

/** Hash the actual response, not timestamps or a counter that resets on restart. */
export function conditionalJson(c: Context, data: object) {
  const body = JSON.stringify(data);
  const etag = `"${createHash('sha256').update(body).digest('base64url')}"`;
  c.header('ETag', etag);
  c.header('Access-Control-Expose-Headers', 'ETag');
  c.header('Cache-Control', 'private, no-store');
  const condition = c.req.header('If-None-Match');
  if (condition === '*' || condition?.match(/"[^"]*"/g)?.includes(etag)) {
    return c.body(null, 304);
  }
  return c.body(body, 200, { 'Content-Type': 'application/json' });
}
