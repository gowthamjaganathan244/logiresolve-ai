import { call } from '@/lib/api/client';
import { ENDPOINT_NAMES, matchEndpoint } from '@/lib/api/endpoints';
import { schemas } from '@/lib/api/contracts';
import { clock } from '@/lib/utilities/time';

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

describe('endpoint registry', () => {
  it('has a request schema for every endpoint', () => {
    for (const n of ENDPOINT_NAMES) expect(schemas[n], n).toBeDefined();
  });
  it('prefers literal routes over parameters', () => {
    expect(matchEndpoint('GET', '/connect/contacts/history')?.name).toBe('getContactHistory');
    expect(matchEndpoint('GET', '/connect/contacts/CT-7792')).toMatchObject({ name: 'getContact', params: { contactId: 'CT-7792' } });
    expect(matchEndpoint('POST', '/cases/C-83884/actions/current/approve')?.name).toBe('approveAction');
    expect(matchEndpoint('DELETE', '/cases')).toBeNull();
  });
  it('normalises and validates tracking numbers', () => {
    expect(schemas.getShipment.parse({ shipmentId: ' au938472 ' }).shipmentId).toBe('AU938472');
    expect(schemas.getShipment.safeParse({ shipmentId: 'XX1' }).success).toBe(false);
  });
});

describe('browser API client', () => {
  it('sends CSRF, request-id and idempotency headers on commands', async () => {
    const fetchImpl = vi.fn((_url: string, init?: RequestInit) => {
      const h = init!.headers as Record<string, string>;
      expect(h['x-requested-with']).toBe('logiresolve');
      expect(h['x-request-id']).toMatch(/^req-/);
      expect(h['idempotency-key']).toBe('key-1');
      return json(200, { ok: true, data: { caseId: 'C-1' }, meta: { now: Date.parse('2026-10-18T05:00:00Z') } });
    });
    const r = await call('addNote', { caseId: 'C-83884', text: 'hi' }, { fetchImpl: fetchImpl as never, idempotencyKey: 'key-1' });
    expect(r.ok).toBe(true);
    expect(fetchImpl.mock.calls[0]![0]).toBe('/api/v1/cases/C-83884/notes');
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]!.body))).toEqual({ text: 'hi' });
    expect(Math.abs(clock.now() - Date.parse('2026-10-18T05:00:00Z'))).toBeLessThan(1000);
  });
  it('puts GET parameters in the query string and skips empty values', async () => {
    const fetchImpl = vi.fn((_url: string, _init?: RequestInit) => json(200, { ok: true, data: {}, meta: {} }));
    await call('listCases', { q: '', status: 'ACTIVE', limit: 25 }, { fetchImpl: fetchImpl as never });
    expect(fetchImpl.mock.calls[0]![0]).toBe('/api/v1/cases?status=ACTIVE&limit=25');
  });
  it('maps a timeout to TIMEOUT without throwing', async () => {
    const fetchImpl = vi.fn(
      (_u: string, init?: RequestInit) =>
        new Promise<Response>((_, rej) =>
          init!.signal!.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))),
        ),
    );
    const r = await call('getMetrics', {}, { fetchImpl: fetchImpl as never, timeoutMs: 30 });
    expect(r).toMatchObject({ ok: false, error: { code: 'TIMEOUT', retryable: true } });
  });
  it('returns server errors as results', async () => {
    const fetchImpl = vi.fn(() => json(403, { ok: false, error: { code: 'FORBIDDEN', message: 'No', retryable: false }, meta: {} }));
    const r = await call('getAnalytics', {}, { fetchImpl: fetchImpl as never });
    expect(r).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });
  it('handles non-JSON and network failures', async () => {
    const html = vi.fn(() => Promise.resolve(new Response('<html>', { status: 502 })));
    expect(await call('getMetrics', {}, { fetchImpl: html as never })).toMatchObject({ ok: false, error: { code: 'UNAVAILABLE' } });
    const down = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(await call('getMetrics', {}, { fetchImpl: down as never })).toMatchObject({
      ok: false,
      error: { code: 'UNAVAILABLE', retryable: true },
    });
  });
});
