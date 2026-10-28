/**
 * Contract tests for the first AWS slice. The same assertions run against
 *   - the Lambda handlers in-process with an in-memory repository (local.test.ts), and
 *   - the deployed dev API with real Cognito tokens and DynamoDB (remote.test.ts).
 * Shapes come from docs/API_CONTRACTS.md and src/lib/api/contracts.ts.
 */
export interface Res {
  status: number;
  headers: Record<string, string>;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}
export interface Target {
  request(
    method: string,
    path: string,
    opts?: { token?: string; body?: unknown; rawBody?: string; idempotencyKey?: string; requestId?: string },
  ): Promise<Res>;
  tokens(): { customer: string; agent: string; lead: string };
  /** Eventually consistent reads (GSIs) may need a moment on AWS. */
  eventually<T>(fn: () => Promise<T>, ok: (v: T) => boolean): Promise<T>;
  /** The data store the health check is expected to have verified. */
  store: 'dynamodb' | 'in-memory';
}
const key = () => `contract-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function defineContractSuite(name: string, getTarget: () => Target) {
  describe(`${name}: health`, () => {
    it('GET /health reports the data store it actually checked', async () => {
      const t = getTarget();
      const r = await t.request('GET', '/health');
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ status: 'ok', mode: t.store === 'dynamodb' ? 'live' : 'local' });
      expect(r.body.checks).toEqual({ [t.store]: 'ok' });
    });
  });

  describe(`${name}: shipment lookup`, () => {
    it('anonymous callers get the public view only', async () => {
      const r = await getTarget().request('GET', '/shipments/AU938472', { requestId: 'contract-req-0001' });
      expect(r.status).toBe(200);
      expect(r.headers['x-request-id']).toBe('contract-req-0001');
      expect(r.body.ok).toBe(true);
      expect(r.body.meta).toMatchObject({ source: 'live', simulated: false, requestId: 'contract-req-0001' });
      const s = r.body.data;
      expect(s).toMatchObject({
        shipmentId: 'AU938472',
        access: 'public',
        status: 'IN_TRANSIT',
        serviceLevel: 'EXPRESS',
        openCaseId: null,
      });
      expect(s.scanGap).toMatchObject({ thresholdHours: 24, level: 'breach' });
      expect(s.exceptions.map((e: { kind: string }) => e.kind)).toEqual(expect.arrayContaining(['SCAN_GAP', 'CARRIER']));
      for (const hidden of ['address', 'customer', 'customerId', 'declaredValue', 'customerRef', 'demoVerificationHint'])
        expect(s).not.toHaveProperty(hidden);
    });
    it('normalises tracking numbers', async () => {
      const r = await getTarget().request('GET', '/shipments/au938472');
      expect(r.status).toBe(200);
      expect(r.body.data.shipmentId).toBe('AU938472');
    });
    it('rejects malformed IDs and reports unknown shipments', async () => {
      const bad = await getTarget().request('GET', '/shipments/XY12');
      expect(bad.status).toBe(400);
      expect(bad.body.error.code).toBe('VALIDATION');
      const missing = await getTarget().request('GET', '/shipments/AU999999');
      expect(missing.status).toBe(404);
      expect(missing.body.error).toMatchObject({ code: 'NOT_FOUND', retryable: false });
    });
    it('the owning customer sees their address; staff see customer details', async () => {
      const t = getTarget();
      const owner = await t.request('GET', '/shipments/AU938472', { token: t.tokens().customer });
      expect(owner.status).toBe(200);
      expect(owner.body.data.access).toBe('owner');
      expect(owner.body.data.address.postcode).toBe('3000');
      expect(owner.body.data).not.toHaveProperty('customer');
      const other = await t.request('GET', '/shipments/AU938744', { token: t.tokens().customer });
      expect(other.body.data.access).toBe('public');
      const staff = await t.request('GET', '/shipments/AU938472', { token: t.tokens().agent });
      expect(staff.body.data).toMatchObject({ access: 'staff', customerId: 'CUST-104', customer: { name: 'Priya Raman' } });
    });
    it('rejects an invalid token instead of treating it as anonymous', async () => {
      const r = await getTarget().request('GET', '/shipments/AU938472', { token: 'eyJhbGciOiJSUzI1NiJ9.e30.invalid' });
      expect(r.status).toBe(401);
      expect(r.body.error.code).toBe('UNAUTHENTICATED');
    });
  });

  describe(`${name}: tracking events and case references`, () => {
    it('returns events newest first', async () => {
      const r = await getTarget().request('GET', '/shipments/AU938472/events');
      expect(r.status).toBe(200);
      const titles = r.body.data.map((e: { title: string }) => e.title);
      expect(titles).toEqual(['Arrived at Sydney distribution centre', 'In transit to destination depot', 'Collected from sender']);
      const at = r.body.data.map((e: { at: string }) => Date.parse(e.at));
      expect([...at].sort((a, b) => b - a)).toEqual(at);
    });
    it('returns case references for a shipment', async () => {
      const r = await getTarget().request('GET', '/shipments/AU938833/cases');
      expect(r.status).toBe(200);
      expect(r.body.data).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ caseId: 'C-83890', type: 'MISSING', status: 'ESCALATED', policyId: expect.any(String) }),
        ]),
      );
    });
  });

  describe(`${name}: createInvestigation`, () => {
    it('requires an Idempotency-Key and a JSON body', async () => {
      const noKey = await getTarget().request('POST', '/cases', { body: { shipmentId: 'AU938981' } });
      expect(noKey.status).toBe(400);
      expect(noKey.body.error.message).toMatch(/Idempotency-Key/);
      const notJson = await getTarget().request('POST', '/cases', { rawBody: '{oops', idempotencyKey: key() });
      expect(notJson.status).toBe(400);
    });
    it('anonymous callers must confirm the delivery postcode', async () => {
      const t = getTarget();
      const missing = await t.request('POST', '/cases', { body: { shipmentId: 'AU938981' }, idempotencyKey: key() });
      expect(missing.status).toBe(400);
      expect(missing.body.error.fields).toMatchObject({ postcode: 'Required' });
      const wrong = await t.request('POST', '/cases', {
        body: { shipmentId: 'AU938981', verification: { postcode: '0000' } },
        idempotencyKey: key(),
      });
      expect(wrong.status).toBe(400);
      expect(wrong.body.error.message).toMatch(/doesn’t match/);
    });
    let created = '';
    it('creates a case once and replays the same key', async () => {
      const t = getTarget();
      const k = key();
      const body = { shipmentId: 'AU938981', verification: { postcode: '6230' } };
      const first = await t.request('POST', '/cases', { body, idempotencyKey: k });
      expect(first.status).toBe(200);
      expect(first.body.data).toMatchObject({ caseId: expect.stringMatching(/^C-\d{5}$/), priority: 'P1', existing: false });
      expect(first.body.meta).toMatchObject({ source: 'live', simulated: false });
      created = first.body.data.caseId;
      const replay = await t.request('POST', '/cases', { body, idempotencyKey: k });
      expect(replay.status).toBe(200);
      expect(replay.body.data).toEqual(first.body.data);
      expect(replay.body.meta.idempotentReplay).toBe(true);
      const again = await t.request('POST', '/cases', { body, idempotencyKey: key() });
      expect(again.body.data).toMatchObject({ caseId: created, existing: true });
    });
    it('the new case appears on the shipment', async () => {
      const t = getTarget();
      const refs = await t.eventually(
        () => t.request('GET', '/shipments/AU938981/cases'),
        (r) => r.body.data?.some((c: { caseId: string }) => c.caseId === created),
      );
      expect(refs.body.data.find((c: { caseId: string }) => c.caseId === created)).toMatchObject({
        type: 'MISSING',
        status: 'AWAITING_APPROVAL',
      }); // high-risk depot trace needs a lead, as in demo mode;
      const s = await t.eventually(
        () => t.request('GET', '/shipments/AU938981'),
        (r) => r.body.data?.openCaseId === created,
      );
      expect(s.body.data.openCaseId).toBe(created);
    });
    it('refuses shipments that are not eligible', async () => {
      const r = await getTarget().request('POST', '/cases', {
        body: { shipmentId: 'AU938519', verification: { postcode: '2612' } },
        idempotencyKey: key(),
      });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('CONFLICT');
    });
    it('the owner needs no postcode; staff can open cases directly', async () => {
      const t = getTarget();
      const owner = await t.request('POST', '/cases', {
        token: t.tokens().customer,
        body: { shipmentId: 'AU938472', type: 'DELAY' },
        idempotencyKey: key(),
      });
      expect(owner.status).toBe(200);
      expect(owner.body.data).toMatchObject({ priority: 'P1', existing: false });
      const staff = await t.request('POST', '/cases', { token: t.tokens().agent, body: { shipmentId: 'AU939021' }, idempotencyKey: key() });
      expect(staff.status).toBe(200);
      expect(staff.body.data.existing).toBe(false);
    });
    it('rate-limits repeated wrong postcodes', async () => {
      const t = getTarget();
      for (let i = 0; i < 5; i++) {
        const r = await t.request('POST', '/cases', {
          body: { shipmentId: 'AU939015', verification: { postcode: '0000' } },
          idempotencyKey: key(),
        });
        expect(r.status).toBe(400);
      }
      const locked = await t.request('POST', '/cases', {
        body: { shipmentId: 'AU939015', verification: { postcode: '2640' } },
        idempotencyKey: key(),
      });
      expect(locked.status).toBe(429);
      expect(locked.body.error).toMatchObject({ code: 'RATE_LIMITED', retryable: true });
    });
  });

  describe(`${name}: routing`, () => {
    it('unknown routes return the error envelope', async () => {
      const r = await getTarget().request('GET', '/nope');
      expect(r.status).toBe(404);
      expect(r.body).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    });
  });
}
