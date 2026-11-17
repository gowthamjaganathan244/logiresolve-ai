import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLES } from '@/lib/domain/roles';
import { ApiFailure } from '@/lib/api/result';
import { AWS_ROUTES, LiveBackend } from '@/lib/server/live/live-backend';
import type { RequestContext } from '@/lib/server/types';

const BASE = 'https://api.example.test/v1';
const ctx = (over: Partial<RequestContext> = {}): RequestContext => ({
  role: 'customer',
  user: ROLES.customer.user,
  requestId: 'req-test-0001',
  idToken: 'header.payload.signature',
  principal: 'sub-1',
  ...over,
});
type Call = { url: string; method: string; headers: Record<string, string>; body?: unknown };

function fake(responses: Record<string, { status: number; body: unknown } | (() => Promise<never>)>) {
  const calls: Call[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    const path = url.replace(BASE, '');
    calls.push({
      url: path,
      method: String(init.method),
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    const r = responses[`${init.method} ${path}`];
    if (!r) return new Response(JSON.stringify({ message: 'Missing Authentication Token' }), { status: 403 });
    if (typeof r === 'function') return r();
    return new Response(JSON.stringify(r.body), { status: r.status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'OK';
  } catch (e) {
    // Name check, not instanceof: some tests re-import the module graph.
    return e instanceof ApiFailure || (e as Error).name === 'ApiFailure' ? `${(e as ApiFailure).code}: ${(e as Error).message}` : String(e);
  }
};

describe('LiveBackend (deployed AWS API adapter)', () => {
  beforeEach(() => {
    vi.stubEnv('LOGIRESOLVE_API_BASE_URL', BASE);
    vi.stubEnv('LOGIRESOLVE_API_AUTH_SCHEME', 'raw');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('documents the eight original routes and the staff routes', () => {
    const routes = Object.values(AWS_ROUTES).join('\n');
    for (const r of [
      'GET /shipments/{shipmentId}',
      'GET /shipments/{shipmentId}/events',
      'GET /shipments/{shipmentId}/cases',
      'GET /cases/{caseId}',
      'POST /cases/investigation',
      'POST /cases/{caseId}/redelivery',
      'POST /cases/{caseId}/escalate',
      'POST /assistant/message',
      'GET /staff/cases',
      'GET /staff/cases/{caseId}',
      'GET /staff/shipments',
      'GET /staff/shipments/{shipmentId}',
    ])
      expect(routes).toContain(r);
  });

  it('sends staff reads to the staff API and reports a missing deployment clearly', async () => {
    const f = fake({
      'GET /staff/cases': {
        status: 200,
        body: {
          cases: [{ caseId: 'LR-a45e90e6c95e', shipmentId: 'AU938472', status: 'ESCALATION_REQUESTED', createdAt: '2026-10-27T09:00:00Z' }],
        },
      },
      'GET /staff/shipments/AU938472': {
        status: 200,
        body: {
          shipment: { shipmentId: 'AU938472', customerId: 'CUST-104', status: 'IN_TRANSIT' },
          events: [{ timestamp: '2026-10-26T06:00:00+11:00', description: 'Picked up' }],
          cases: [],
        },
      },
    });
    const b = new LiveBackend(f.impl);
    const agent = ctx({ role: 'agent' });
    const page = await b.handle('listCases', { status: 'ACTIVE' }, agent);
    expect(page.items[0]).toMatchObject({ caseId: 'LR-a45e90e6c95e', statusLabel: 'Escalation requested', untracked: true });
    const s = await b.handle('getShipment', { shipmentId: 'AU938472' }, agent);
    expect(s).toMatchObject({ access: 'staff', customerId: 'CUST-104' });
    expect(f.calls.map((c) => c.url)).toEqual(['/staff/cases', '/staff/shipments/AU938472']);
    const missing = new LiveBackend(fake({}).impl);
    expect(await code(missing.handle('listShipments', {}, agent))).toMatch(/^NOT_CONFIGURED: This AWS route isn’t deployed yet/);
  });

  it('calls the deployed routes with the raw Cognito ID token and maps the replies', async () => {
    const f = fake({
      'GET /shipments/AU938472': {
        status: 200,
        body: { shipmentId: 'AU938472', status: 'IN_TRANSIT', serviceLevel: 'EXPRESS', origin: 'Sydney NSW', destination: 'Melbourne VIC' },
      },
      'GET /shipments/AU938472/events': {
        status: 200,
        body: { events: [{ timestamp: '2026-10-26T06:00:00+11:00', description: 'Picked up' }] },
      },
      'GET /shipments/AU938472/cases': { status: 200, body: { cases: [{ caseId: 'LR-a45e90e6c95e', status: 'ESCALATION_REQUESTED' }] } },
      'GET /cases/LR-a45e90e6c95e': { status: 200, body: { caseId: 'LR-a45e90e6c95e', status: 'ESCALATION_REQUESTED' } },
      'POST /cases/investigation': { status: 201, body: { caseId: 'LR-111111111111' } },
      'POST /cases/LR-a45e90e6c95e/redelivery': { status: 200, body: { caseId: 'LR-a45e90e6c95e', status: 'REDELIVERY_REQUESTED' } },
      'POST /assistant/message': {
        status: 200,
        body: { answer: 'In transit.', verifiedCases: [], caseStatusChecked: true, aiAnswerFiltered: false },
      },
    });
    const b = new LiveBackend(f.impl);
    expect((await b.handle('getShipment', { shipmentId: 'AU938472' }, ctx())).backendStatus).toBe('IN_TRANSIT');
    expect(await b.handle('getTrackingEvents', { shipmentId: 'AU938472' }, ctx())).toHaveLength(1);
    expect((await b.handle('getCasesForShipment', { shipmentId: 'AU938472' }, ctx()))[0]?.statusLabel).toBe('Escalation requested');
    expect((await b.handle('getCaseSummary', { caseId: 'LR-a45e90e6c95e' }, ctx())).canRequestEscalation).toBe(false);
    expect(
      await b.handle(
        'createInvestigation',
        { shipmentId: 'AU938472', reason: 'No tracking scan for more than 24 hours' },
        ctx({ idempotencyKey: 'k-inv-1' }),
      ),
    ).toEqual({
      caseId: 'LR-111111111111',
      nextUpdateBy: null,
      existing: false,
    });
    expect((await b.handle('requestCaseRedelivery', { caseId: 'LR-a45e90e6c95e' }, ctx({ idempotencyKey: 'k-red-1' }))).backendStatus).toBe(
      'REDELIVERY_REQUESTED',
    );
    const a = await b.handle('sendAssistantMessage', { shipmentId: 'AU938472', message: 'status?' }, ctx());
    expect(a.generatedBy).toBe('bedrock-agent');
    expect(a.summary).toBe('In transit.');

    expect(f.calls.every((c) => c.headers.authorization === 'header.payload.signature')).toBe(true);
    expect(f.calls.find((c) => c.url === '/cases/investigation')?.body).toEqual({
      shipmentId: 'AU938472',
      reason: 'No tracking scan for more than 24 hours',
    });
    expect(f.calls.find((c) => c.url === '/assistant/message')?.body).toEqual({ shipmentId: 'AU938472', message: 'status?' });
  });

  it('can send a Bearer token instead when configured', async () => {
    vi.stubEnv('LOGIRESOLVE_API_AUTH_SCHEME', 'bearer');
    vi.resetModules();
    const { LiveBackend: Fresh } = await import('@/lib/server/live/live-backend');
    const f = fake({ 'GET /shipments/AU938472/events': { status: 200, body: [] } });
    await new Fresh(f.impl).handle('getTrackingEvents', { shipmentId: 'AU938472' }, ctx());
    expect(f.calls[0]?.headers.authorization).toBe('Bearer header.payload.signature');
  });

  it('maps every error class to a safe message and never leaks 5xx details', async () => {
    const b = (status: number, body: unknown = { message: 'Internal error at arn:aws:lambda:secret' }) =>
      new LiveBackend(fake({ 'GET /shipments/AU938472': { status, body } }).impl);
    expect(await code(b(400, { message: 'shipmentId is invalid' }).handle('getShipment', { shipmentId: 'AU938472' }, ctx()))).toBe(
      'VALIDATION: shipmentId is invalid',
    );
    expect(await code(b(401, { message: 'Unauthorized' }).handle('getShipment', { shipmentId: 'AU938472' }, ctx()))).toBe(
      'UNAUTHENTICATED: The LogiResolve API rejected your sign-in. Sign in again, or contact support if this continues.',
    );
    expect(await code(b(403).handle('getShipment', { shipmentId: 'AU938472' }, ctx()))).toBe(
      'FORBIDDEN: The service denied access to this shipment. Check your account access or contact support.',
    );
    // A refused detail route must not fall back to a list route.
    const denied = { status: 403, body: { message: 'Staff access only' } };
    const staffCalls = fake({ 'GET /staff/shipments/AU938472': denied, 'GET /staff/shipments': denied, 'GET /staff/cases': denied });
    const staff403 = new LiveBackend(staffCalls.impl);
    expect(await code(staff403.handle('getShipment', { shipmentId: 'AU938472' }, ctx({ role: 'agent' })))).toBe(
      'FORBIDDEN: The service denied access to this shipment. Check your account access or contact support.',
    );
    expect(staffCalls.calls.map((c) => c.url)).toEqual(['/staff/shipments/AU938472']);
    expect(await code(b(404, {}).handle('getShipment', { shipmentId: 'AU938472' }, ctx()))).toBe(
      'NOT_FOUND: We couldn’t find that shipment.',
    );
    expect(await code(b(429).handle('getShipment', { shipmentId: 'AU938472' }, ctx()))).toMatch(/^RATE_LIMITED/);
    const five = await code(b(500).handle('getShipment', { shipmentId: 'AU938472' }, ctx()));
    expect(five).toMatch(/^UNAVAILABLE/);
    expect(five).not.toMatch(/arn:aws/);
    expect(await code(b(200, 'not json').handle('getShipment', { shipmentId: 'AU938472' }, ctx()))).toMatch(
      /^UNAVAILABLE: The LogiResolve API returned data/,
    );
  });

  it('reports timeouts and network failures without claiming success', async () => {
    const abort = () => Promise.reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    const net = () => Promise.reject(new TypeError('fetch failed'));
    expect(
      await code(
        new LiveBackend(fake({ 'POST /cases/investigation': abort }).impl).handle('createInvestigation', { shipmentId: 'AU938472' }, ctx()),
      ),
    ).toMatch(/^TIMEOUT: .*can’t confirm/);
    expect(
      await code(new LiveBackend(fake({ 'GET /shipments/AU938472': net }).impl).handle('getShipment', { shipmentId: 'AU938472' }, ctx())),
    ).toMatch(/^UNAVAILABLE/);
  });

  it('turns a duplicate investigation into the existing case, and repeat requests into conflicts', async () => {
    const f = fake({
      'POST /cases/investigation': { status: 409, body: { message: 'exists', existingCaseId: 'LR-a45e90e6c95e' } },
      'POST /cases/LR-a6761f972d71/redelivery': { status: 409, body: { message: 'Redelivery already requested' } },
      'POST /cases/LR-a45e90e6c95e/escalate': { status: 409, body: {} },
    });
    const b = new LiveBackend(f.impl);
    expect(await b.handle('createInvestigation', { shipmentId: 'AU938472' }, ctx())).toEqual({
      caseId: 'LR-a45e90e6c95e',
      nextUpdateBy: null,
      existing: true,
    });
    expect(await code(b.handle('requestCaseRedelivery', { caseId: 'LR-a6761f972d71' }, ctx()))).toBe(
      'CONFLICT: A redelivery has already been requested for this case.',
    );
    expect(await code(b.handle('requestCaseEscalation', { caseId: 'LR-a45e90e6c95e' }, ctx()))).toBe(
      'CONFLICT: An escalation has already been requested for this case.',
    );
    const noId = new LiveBackend(fake({ 'POST /cases/investigation': { status: 409, body: { message: 'Duplicate investigation' } } }).impl);
    expect(await code(noId.handle('createInvestigation', { shipmentId: 'AU938472' }, ctx()))).toBe('CONFLICT: Duplicate investigation');
  });

  it('replays a retried command instead of writing twice', async () => {
    const f = fake({ 'POST /cases/investigation': { status: 201, body: { caseId: 'LR-222222222222' } } });
    const b = new LiveBackend(f.impl);
    const c = ctx({ idempotencyKey: 'same-key-123', principal: 'sub-replay' });
    const first = await b.handle('createInvestigation', { shipmentId: 'AU938472' }, c);
    const second = await b.handle('createInvestigation', { shipmentId: 'AU938472' }, c);
    expect(second).toEqual(first);
    expect(f.calls.filter((x) => x.url === '/cases/investigation')).toHaveLength(1);
  });

  it('requires a token and configuration, and refuses features the API does not have', async () => {
    const b = new LiveBackend(fake({}).impl);
    expect(await code(b.handle('getShipment', { shipmentId: 'AU938472' }, ctx({ idToken: undefined })))).toBe(
      'UNAUTHENTICATED: Sign in to continue.',
    );
    expect(await code(b.handle('reportDamage', { shipmentId: 'AU938472', photos: [] }, ctx()))).toMatch(/^NOT_CONFIGURED/);
    vi.stubEnv('LOGIRESOLVE_API_BASE_URL', '');
    vi.resetModules();
    const { LiveBackend: Fresh } = await import('@/lib/server/live/live-backend');
    expect(await code(new Fresh(fake({}).impl).handle('getShipment', { shipmentId: 'AU938472' }, ctx()))).toMatch(/^NOT_CONFIGURED/);
  });
});

describe('staff routes deployed as list-only (the Python staff Lambda)', () => {
  const missing = { status: 403, body: { message: 'Missing Authentication Token' } };
  const routes = {
    'GET /staff/shipments/AU938472': missing,
    'GET /staff/cases/LR-a45e90e6c95e': missing,
    'GET /staff/shipments': {
      status: 200,
      body: { items: [{ shipmentId: 'AU938472', status: 'IN_TRANSIT', customerId: 'CUST-104' }], count: 1 },
    },
    'GET /staff/cases': {
      status: 200,
      body: { items: [{ caseId: 'LR-a45e90e6c95e', shipmentId: 'AU938472', status: 'ESCALATION_REQUESTED' }] },
    },
    'GET /shipments/AU938472/events': { status: 403, body: { message: 'Forbidden' } },
    'GET /staff/summary': { status: 200, body: { summary: { totalShipments: 1, totalCases: 1, openCases: 1 } } },
  };
  it('reads staff tracking and case detail from the list routes', async () => {
    const b = new LiveBackend(fake(routes).impl);
    const s = (await b.handle('getShipment', { shipmentId: 'AU938472' }, ctx({ role: 'admin' }))) as { shipmentId: string };
    expect(s.shipmentId).toBe('AU938472');
    const cases = (await b.handle('getCasesForShipment', { shipmentId: 'AU938472' }, ctx({ role: 'admin' }))) as { caseId: string }[];
    expect(cases.map((c) => c.caseId)).toEqual(['LR-a45e90e6c95e']);
    const c = (await b.handle('getCase', { caseId: 'LR-a45e90e6c95e' }, ctx({ role: 'agent' }))) as {
      caseId: string;
      auditUnavailable: boolean;
    };
    expect(c).toMatchObject({ caseId: 'LR-a45e90e6c95e', auditUnavailable: true });
    // Events: no staff route and not the user's own shipment → said plainly, not faked.
    expect(await code(b.handle('getTrackingEvents', { shipmentId: 'AU938472' }, ctx({ role: 'admin' })))).toMatch(
      /^NOT_CONFIGURED: Tracking history for staff needs/,
    );
    const m = (await b.handle('getMetrics', {}, ctx({ role: 'lead' }))) as { summary: { shipments: number; source: string } };
    expect(m.summary).toMatchObject({ shipments: 1, source: 'summary' });
  });
  it('keeps the overview working when the summary is refused, and says why', async () => {
    const b = new LiveBackend(fake({ ...routes, 'GET /staff/summary': { status: 403, body: { message: 'Forbidden' } } }).impl);
    const m = (await b.handle('getMetrics', {}, ctx({ role: 'admin' }))) as { summary: { source: string }; summaryProblem: string };
    expect(m.summary.source).toBe('lists');
    expect(m.summaryProblem).toMatch(/HTTP 403/);
  });
  it('never lets a support agent reach the summary', async () => {
    const f = fake(routes);
    expect(await code(new LiveBackend(f.impl).handle('getMetrics', {}, ctx({ role: 'agent' })))).toMatch(/^FORBIDDEN/);
    expect(f.calls.map((c) => c.url)).not.toContainEqual(expect.stringContaining('/staff/summary'));
  });
});

describe('deployed staff detail routes (shapes not confirmed: wrapped or plain)', () => {
  it('reads a plain shipment from GET /staff/shipments/{id}, events from /events and cases from the case list', async () => {
    const b = new LiveBackend(
      fake({
        'GET /staff/shipments/AU938472': {
          status: 200,
          body: { shipmentId: 'AU938472', status: 'IN_TRANSIT', serviceLevel: 'EXPRESS', lastScanAt: '2026-10-26T06:00:00+11:00' },
        },
        'GET /staff/shipments/AU938472/events': {
          status: 200,
          body: {
            events: [{ occurredAt: '2026-10-26T06:00:00+11:00', status: 'ARRIVED_AT_FACILITY', location: 'Sydney Parcel Facility' }],
          },
        },
        'GET /staff/cases': {
          status: 200,
          body: { cases: [{ caseId: 'LR-a45e90e6c95e', shipmentId: 'AU938472', status: 'ESCALATION_REQUESTED' }] },
        },
        'GET /staff/cases/LR-a45e90e6c95e': {
          status: 200,
          body: { caseId: 'LR-a45e90e6c95e', shipmentId: 'AU938472', status: 'ESCALATION_REQUESTED' },
        },
      }).impl,
    );
    const s = (await b.handle('getShipment', { shipmentId: 'AU938472' }, ctx({ role: 'admin' }))) as { serviceLevel: string };
    expect(s.serviceLevel).toBe('EXPRESS');
    const ev = (await b.handle('getTrackingEvents', { shipmentId: 'AU938472' }, ctx({ role: 'agent' }))) as { title: string }[];
    expect(ev.map((e) => e.title)).toEqual(['Arrived at facility']);
    const cs = (await b.handle('getCasesForShipment', { shipmentId: 'AU938472' }, ctx({ role: 'lead' }))) as { caseId: string }[];
    expect(cs.map((c) => c.caseId)).toEqual(['LR-a45e90e6c95e']);
    const c = (await b.handle('getCase', { caseId: 'LR-a45e90e6c95e' }, ctx({ role: 'agent' }))) as { statusLabel: string };
    expect(c.statusLabel).toBe('Escalation requested');
  });
});
