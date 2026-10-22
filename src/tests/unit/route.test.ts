// @vitest-environment node
import { NextRequest } from 'next/server';
import { GET, POST } from '@/app/api/v1/[...path]/route';
import { demoBackend } from '@/lib/server/demo/backend';

const req = (method: string, path: string, opts: { role?: string; body?: unknown; csrf?: boolean; origin?: string } = {}) =>
  new NextRequest(`http://localhost:3000/api/v1${path}`, {
    method,
    headers: {
      host: 'localhost:3000',
      cookie: `lr-role=${opts.role ?? 'lead'}`,
      ...(opts.csrf === false ? {} : { 'x-requested-with': 'logiresolve' }),
      ...(opts.origin ? { origin: opts.origin } : {}),
      'content-type': 'application/json',
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
const ctx = (path: string) => ({ params: Promise.resolve({ path: path.split('/').filter(Boolean) }) });
const run = async (method: string, path: string, opts?: Parameters<typeof req>[2]) => {
  const res = await (method === 'GET' ? GET : POST)(req(method, path, opts), ctx(path));
  return { status: res.status, body: await res.json() };
};

beforeEach(() => demoBackend.reset());

describe('API route handler', () => {
  it('returns the envelope with request ID and simulated provenance', async () => {
    const r = await run('GET', '/shipments/AU938472');
    expect(r.status).toBe(200);
    expect(r.body.meta).toMatchObject({ source: 'demo', simulated: true });
    expect(r.body.meta.requestId).toMatch(/^req-/);
  });
  it('rejects commands without the CSRF header or from another origin', async () => {
    expect((await run('POST', '/cases', { body: { shipmentId: 'AU938472' }, csrf: false })).status).toBe(403);
    expect((await run('POST', '/cases', { body: { shipmentId: 'AU938472' }, origin: 'https://evil.example' })).status).toBe(403);
  });
  it('validates input at the boundary', async () => {
    const r = await run('POST', '/cases/C-83884/notes', { body: { text: '' } });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION');
    expect((await run('GET', '/shipments/not-a-number')).status).toBe(400);
  });
  it('enforces permissions from the session, not the client', async () => {
    const r = await run('GET', '/cases', { role: 'customer' });
    expect(r.status).toBe(403);
  });
  it('returns 404 for unknown routes and records', async () => {
    expect((await run('GET', '/nope')).status).toBe(404);
    expect((await run('GET', '/cases/C-11111')).body.error.code).toBe('NOT_FOUND');
  });
});
