// @vitest-environment node
/** Live adapter (Next.js server → API Gateway): headers and error mapping. No network: fetch is mocked. */
import { ROLES } from '@/lib/domain/roles';

const ctx = (accessToken?: string) => ({ role: 'customer' as const, user: ROLES.customer.user, requestId: 'req-test-0001', accessToken });

beforeAll(() => {
  process.env.LOGIRESOLVE_API_BASE_URL = 'https://api.example.test/v1';
});
afterEach(() => vi.unstubAllGlobals());

async function live() {
  const { LiveBackend } = await import('@/lib/server/live/live-backend');
  return new LiveBackend();
}

it('sends no Authorization header for anonymous public reads', async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, data: { shipmentId: 'AU938472' } }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  const data = await (await live()).handle('getShipment', { shipmentId: 'AU938472' }, ctx());
  expect(data).toEqual({ shipmentId: 'AU938472' });
  const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
  expect(String(url)).toBe('https://api.example.test/v1/shipments/AU938472');
  expect(init.headers).not.toHaveProperty('authorization');
  expect(init.headers).toMatchObject({ 'x-request-id': 'req-test-0001' });
});

it('forwards the bearer token and idempotency key for signed-in commands', async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, data: { caseId: 'C-83921' } }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  await (await live()).handle('createInvestigation', { shipmentId: 'AU938472' }, { ...ctx('tok'), idempotencyKey: 'idem-12345678' });
  const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
  expect(init.headers).toMatchObject({ authorization: 'Bearer tok', 'idempotency-key': 'idem-12345678' });
});

it('maps the API error envelope (message and fields) to an ApiFailure', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            ok: false,
            error: { code: 'VALIDATION', message: 'That postcode doesn’t match this shipment.', fields: { postcode: 'Doesn’t match' } },
          }),
          { status: 400 },
        ),
    ),
  );
  await expect((await live()).handle('getShipment', { shipmentId: 'AU938472' }, ctx())).rejects.toMatchObject({
    code: 'VALIDATION',
    message: 'That postcode doesn’t match this shipment.',
    fields: { postcode: 'Doesn’t match' },
  });
});

it('requires a session for commands before calling the API', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  await expect((await live()).handle('createInvestigation', { shipmentId: 'AU938472' }, ctx())).rejects.toMatchObject({
    code: 'UNAUTHENTICATED',
  });
  expect(fetchMock).not.toHaveBeenCalled();
});
