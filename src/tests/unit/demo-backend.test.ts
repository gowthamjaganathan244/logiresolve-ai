/**
 * Integration tests for the demo backend: every workflow the UI drives, the permission rules, and
 * the promise that all screens read from one consistent dataset.
 */
import { demoBackend } from '@/lib/server/demo/backend';
import { ApiFailure } from '@/lib/api/result';
import { ROLES } from '@/lib/domain/roles';
import type { Role } from '@/lib/domain/types';
import type { EndpointName } from '@/lib/api/endpoints';
import type { ParsedParams } from '@/lib/api/contracts';
import { CASES } from '@/data/demo/cases';
import { CONTACTS } from '@/data/demo/contacts';
import { SHIPMENTS } from '@/data/demo/shipments';
import { CUSTOMERS } from '@/data/demo/people';

const x = (role: Role = 'lead', idempotencyKey?: string) => ({ role, user: ROLES[role].user, requestId: 'test', idempotencyKey });
const call = <N extends EndpointName>(name: N, params: ParsedParams<N>, role: Role = 'lead', key?: string) =>
  demoBackend.handle(name, params, x(role, key));
async function failure(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiFailure) return e;
    throw e;
  }
  throw new Error('expected the call to fail');
}

beforeEach(() => demoBackend.reset());

describe('dataset', () => {
  it('meets the minimum demonstration volumes', () => {
    expect(SHIPMENTS.length).toBeGreaterThanOrEqual(25);
    expect(CASES.length).toBeGreaterThanOrEqual(15);
    expect(CONTACTS.length).toBeGreaterThanOrEqual(8);
    const statuses = new Set(SHIPMENTS.map((s) => s.status));
    for (const st of ['DELIVERED', 'DELAYED', 'EXCEPTION', 'LABEL_CREATED', 'RETURNED', 'IN_TRANSIT', 'DELIVERY_ATTEMPTED'])
      expect(statuses).toContain(st);
    const caseStatuses = new Set(CASES.map((c) => c.status));
    for (const st of ['OPEN', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED', 'REOPENED', 'AWAITING_APPROVAL']) expect(caseStatuses).toContain(st);
  });
  it('is internally consistent: every case and contact points at a real shipment and customer', () => {
    const db = demoBackend.db;
    for (const c of db.cases) {
      const s = db.shipments[c.shipmentId];
      expect(s, c.caseId).toBeDefined();
      expect(c.customerId).toBe(s!.customerId);
      expect(db.customers[c.customerId], c.caseId).toBeDefined();
      expect(c.policyId, c.caseId).not.toBe('');
    }
    for (const ct of db.contacts) {
      expect(db.shipments[ct.shipmentId]?.customerId).toBe(ct.customerId);
      expect(CUSTOMERS[ct.customerId] ?? db.customers[ct.customerId]).toBeDefined();
    }
    const ids = db.cases.map((c) => c.caseId);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('reports the same open-case count on the overview, the queue and analytics', async () => {
    const m = await call('getMetrics', {});
    const q = await call('listCases', { status: 'ACTIVE', limit: 200 });
    const a = await call('getAnalytics', { days: 7 });
    expect(q.total).toBe(m.openCases);
    expect(a.metrics.openCases).toBe(m.openCases);
  });
});

describe('customer investigation scenario', () => {
  it('creates C-83921 and it appears in the ops console with matching metrics', async () => {
    const before = await call('getMetrics', {});
    const r = await call('createInvestigation', { shipmentId: 'AU938472', type: 'DELAY' }, 'customer');
    expect(r).toMatchObject({ caseId: 'C-83921', priority: 'P1', existing: false });
    const c = await call('getCase', { caseId: 'C-83921' });
    expect(c.status).toBe('AWAITING_APPROVAL'); // Express trace is high risk
    expect(c.action?.tool).toBe('requestDepotTrace');
    const after = await call('getMetrics', {});
    expect(after.openCases).toBe(before.openCases + 1);
    const s = await call('getShipment', { shipmentId: 'AU938472' }, 'customer');
    expect(s.openCaseId).toBe('C-83921');
    // A second request returns the same case instead of a duplicate.
    expect(await call('createInvestigation', { shipmentId: 'AU938472', type: 'DELAY' }, 'customer')).toMatchObject({
      caseId: 'C-83921',
      existing: true,
    });
  });
  it('replays an idempotent command instead of applying it twice', async () => {
    const a = await call('createInvestigation', { shipmentId: 'AU938981', type: 'MISSING' }, 'agent', 'k-1');
    const b = await call('createInvestigation', { shipmentId: 'AU938981', type: 'MISSING' }, 'agent', 'k-1');
    expect(b).toEqual(a);
    expect(demoBackend.db.cases.filter((c) => c.shipmentId === 'AU938981')).toHaveLength(1);
  });
});

describe('privacy', () => {
  it('shows the owner their address but hides it from other customers', async () => {
    const own = await call('getShipment', { shipmentId: 'AU938472' }, 'customer');
    expect(own.access).toBe('owner');
    expect(own.address?.line).toBeDefined();
    const other = await call('getShipment', { shipmentId: 'AU938744' }, 'customer');
    expect(other.access).toBe('public');
    expect(other.address).toBeUndefined();
    expect(other.customer).toBeUndefined();
    expect(other.customerId).toBeUndefined();
  });
  it('requires the delivery postcode before a non-owner changes anything', async () => {
    const e = await failure(call('requestRedelivery', { shipmentId: 'AU938702', date: 'COLLECT' }, 'customer'));
    expect(e.code).toBe('VALIDATION');
    const wrong = await failure(
      call('requestRedelivery', { shipmentId: 'AU938702', date: 'COLLECT', verification: { postcode: '9999' } }, 'customer'),
    );
    expect(wrong.message).toMatch(/doesn’t match/);
    const okBooking = await call(
      'requestRedelivery',
      { shipmentId: 'AU938702', date: 'COLLECT', verification: { postcode: '2015' } },
      'customer',
    );
    expect(okBooking.reference).toMatch(/^RD-/);
  });
  it('rate-limits repeated wrong postcodes', async () => {
    for (let i = 0; i < 5; i++)
      await failure(call('createInvestigation', { shipmentId: 'AU938981', verification: { postcode: '0000' } }, 'customer'));
    expect(
      (await failure(call('createInvestigation', { shipmentId: 'AU938981', verification: { postcode: '6230' } }, 'customer'))).code,
    ).toBe('RATE_LIMITED');
  });
});

describe('permissions are enforced by the backend', () => {
  it('blocks customers from staff endpoints', async () => {
    expect((await failure(call('listCases', {}, 'customer'))).code).toBe('FORBIDDEN');
  });
  it('blocks agents from approving high-risk actions and from analytics', async () => {
    expect((await failure(call('approveAction', { caseId: 'C-83884' }, 'agent'))).message).toMatch(/Operations Lead/);
    expect((await failure(call('getAnalytics', {}, 'agent'))).code).toBe('FORBIDDEN');
  });
  it('lets agents assign only themselves', async () => {
    expect((await failure(call('assignCase', { caseId: 'C-83911', assigneeId: 'AG-02' }, 'agent'))).code).toBe('FORBIDDEN');
    const c = await call('assignCase', { caseId: 'C-83911', assigneeId: 'AG-01' }, 'agent');
    expect(c.assignee?.name).toBe('Jordan Lee');
  });
  it('only leads reopen cases and only admins see integrations', async () => {
    expect((await failure(call('reopenCase', { caseId: 'C-83915', reason: 'x' }, 'agent'))).code).toBe('FORBIDDEN');
    expect((await failure(call('getIntegrations', {}, 'lead'))).code).toBe('FORBIDDEN');
  });
});

describe('case management', () => {
  it('request approval → lead approves → next step proposed, all audited', async () => {
    const r1 = await call('requestApproval', { caseId: 'C-83884' }, 'agent');
    expect(r1.action?.state).toBe('awaiting');
    const r2 = await call('approveAction', { caseId: 'C-83884' }, 'lead');
    expect(r2.claim?.id).toMatch(/^CLM-/);
    expect(r2.status).toBe('IN_PROGRESS');
    expect(r2.action?.tool).toBe('notifyCustomer');
    expect(r2.audit.some((a) => a.simulated && /Claim .* lodged/.test(a.text))).toBe(true);
  });
  it('rejects an action and returns the case to open', async () => {
    const c = await call('rejectAction', { caseId: 'C-83884', reason: 'Photos unclear' });
    expect(c.action?.state).toBe('rejected');
    expect(c.status).toBe('OPEN');
  });
  it('address changes need identity verification', async () => {
    expect((await failure(call('approveAction', { caseId: 'C-83917' }))).message).toMatch(/verified/);
    const c = await call('approveAction', { caseId: 'C-83917', verified: true });
    expect(c.addressChange?.applied).toBe(true);
    expect((await call('getShipment', { shipmentId: 'AU938871' })).address?.line).toBe('4/12 Corella Court');
  });
  it('notes, escalation, resolution and reopening follow the state machine', async () => {
    const n = await call('addNote', { caseId: 'C-83911', text: 'Called receiver, no answer.' }, 'agent');
    expect(n.notes.at(-1)?.text).toBe('Called receiver, no answer.');
    const e = await call('escalateCase', { caseId: 'C-83911', reason: 'Customer asked for a person' }, 'agent');
    expect(e.status).toBe('ESCALATED');
    expect((await failure(call('escalateCase', { caseId: 'C-83911' }, 'agent'))).code).toBe('CONFLICT');
    const r = await call('resolveCase', { caseId: 'C-83911', code: 'ADDRESS_UPDATED', note: 'Unit added' }, 'agent');
    expect(r.status).toBe('RESOLVED');
    expect(r.sla.state).toMatch(/MET|MISSED/);
    expect((await failure(call('escalateCase', { caseId: 'C-83911' }, 'agent'))).message).toMatch(/Reopen it first/);
    const o = await call('reopenCase', { caseId: 'C-83911', reason: 'Receiver says the unit is wrong' }, 'lead');
    expect(o.status).toBe('REOPENED');
    expect(o.reopenCount).toBe(1);
    expect(o.previousResolutions).toHaveLength(1);
  });
  it('records evidence uploads only after authorisation, then completes a simulated scan', async () => {
    expect((await failure(call('addAttachment', { caseId: 'C-83918', uploadId: 'UP-fake' }, 'agent'))).code).toBe('VALIDATION');
    expect(
      (
        await failure(
          call('createUploadUrl', { caseId: 'C-83918', name: 'virus.exe', type: 'application/x-msdownload', sizeKb: 10 }, 'agent'),
        )
      ).code,
    ).toBe('VALIDATION');
    const auth = await call('createUploadUrl', { caseId: 'C-83918', name: 'dent.jpg', type: 'image/jpeg', sizeKb: 800 }, 'agent');
    expect(auth.url).toBeNull(); // demo: nothing is uploaded anywhere
    const c = await call('addAttachment', { caseId: 'C-83918', uploadId: auth.uploadId }, 'agent');
    expect(c.attachments.at(-1)).toMatchObject({ name: 'dent.jpg', scanStatus: 'PENDING_SCAN' });
  });
  it('filters and searches the queue', async () => {
    const p1 = await call('listCases', { priority: 'P1', status: 'ACTIVE' });
    expect(p1.items.every((c) => c.priority === 'P1')).toBe(true);
    const q = await call('listCases', { q: 'liam' });
    expect(q.items.some((c) => c.caseId === 'C-83890')).toBe(true);
    const mine = await call('listCases', { assignee: 'me', status: 'ACTIVE' }, 'agent');
    expect(mine.items.every((c) => c.assignee?.id === 'AG-01')).toBe(true);
  });
});

describe('monitoring', () => {
  it('opens a case from a proactive alert and the alert then links to it', async () => {
    const before = await call('listShipments', {});
    const alert = before.alerts.find((a) => a.shipmentId === 'AU939021');
    expect(alert?.openCaseId).toBeNull();
    const { caseId } = await call('openCaseFromAlert', { shipmentId: 'AU939021' });
    const after = await call('listShipments', {});
    expect(after.alerts.find((a) => a.shipmentId === 'AU939021')?.openCaseId).toBe(caseId);
    expect(after.summary.alertsNoCase).toBe(before.summary.alertsNoCase - 1);
    expect((await failure(call('openCaseFromAlert', { shipmentId: 'AU939021' }))).code).toBe('CONFLICT');
  });
  it('filters by depot, carrier status and service', async () => {
    const d = await call('listShipments', { depot: 'Melbourne Port', carrier: 'WEATHER_HOLD', service: 'STANDARD' });
    expect(d.items.length).toBeGreaterThan(0);
    expect(d.items.every((s) => s.depot === 'Melbourne Port' && s.serviceLevel === 'STANDARD')).toBe(true);
  });
  it('agents cannot open cases from alerts', async () => {
    expect((await failure(call('openCaseFromAlert', { shipmentId: 'AU939021' }, 'agent'))).code).toBe('FORBIDDEN');
  });
});

describe('contact centre (simulated Amazon Connect)', () => {
  it('accept → hold → resume → end → wrap-up updates the queue and history', async () => {
    let ct = await call('acceptContact', { contactId: 'CT-7792' }, 'agent');
    expect(ct.state).toBe('CONNECTED');
    ct = await call('holdContact', { contactId: 'CT-7792', hold: true }, 'agent');
    expect(ct.state).toBe('ON_HOLD');
    ct = await call('holdContact', { contactId: 'CT-7792', hold: false }, 'agent');
    expect(ct.state).toBe('CONNECTED');
    ct = await call('endContact', { contactId: 'CT-7792' }, 'agent');
    expect(ct.state).toBe('ACW');
    await call(
      'completeWrapUp',
      { contactId: 'CT-7792', disposition: 'Case updated', caseId: 'C-83890', note: 'Promised a call back' },
      'agent',
    );
    const queue = await call('listContacts', {}, 'agent');
    expect(queue.find((c) => c.contactId === 'CT-7792')).toBeUndefined();
    const history = await call('getContactHistory', {}, 'agent');
    expect(history.find((c) => c.contactId === 'CT-7792')?.disposition).toBe('Case updated');
    const c = await call('getCase', { caseId: 'C-83890' }, 'agent');
    expect(c.audit.at(-1)?.text).toMatch(/CT-7792 wrapped up/);
  });
  it('transfers a contact out of the queue', async () => {
    await call('acceptContact', { contactId: 'CT-7784' }, 'agent');
    const r = await call('transferContact', { contactId: 'CT-7784', target: 'Claims team' }, 'agent');
    expect(r.status).toBe('TRANSFER_REQUESTED');
    expect((await call('listContacts', {}, 'agent')).some((c) => c.contactId === 'CT-7784')).toBe(false);
    expect((await call('getContactHistory', {}, 'agent')).find((c) => c.contactId === 'CT-7784')?.transferTarget).toBe('Claims team');
  });
  it('arranges a callback and moves the contact to after-call work', async () => {
    const ct = await call('requestCallback', { contactId: 'CT-7779', when: 'TOMORROW_AM' }, 'agent');
    expect(ct.state).toBe('ACW');
    expect(ct.callback?.requestedFor).toBe('2026-10-18T22:00:00.000Z'); // 9am AEDT on Mon 19 Oct
  });
  it('rejects invalid contact actions', async () => {
    expect((await failure(call('holdContact', { contactId: 'CT-7784', hold: true }, 'agent'))).message).toMatch(/Only calls/);
    expect((await failure(call('endContact', { contactId: 'CT-7781' }, 'agent'))).code).toBe('CONFLICT');
    await call('setAgentStatus', { status: 'Offline' }, 'agent');
    expect((await failure(call('acceptContact', { contactId: 'CT-7781' }, 'agent'))).message).toMatch(/Available/);
  });
  it('creates a case from the agent workspace', async () => {
    const r = await call('createInvestigation', { shipmentId: 'AU938981', type: 'MISSING', reason: 'Locate missing parcel' }, 'agent');
    const ct = await call('getContact', { contactId: 'CT-7795' }, 'agent');
    expect(ct.handoff.caseId).toBe(r.caseId);
  });
  it('queues a customer handoff with the transcript', async () => {
    const r = await call(
      'requestHumanHandoff',
      { shipmentId: 'AU938989', messages: [{ speaker: 'CUSTOMER', text: 'I want to speak to a person' }] },
      'customer',
    );
    const ct = await call('getContact', { contactId: r.contactId }, 'agent');
    expect(ct.state).toBe('QUEUED');
    expect(ct.transcript[0]?.text).toBe('I want to speak to a person');
  });
});

describe('fault injection', () => {
  it('simulates outages and timeouts for actions only', async () => {
    demoBackend.setSimMode('actions-error');
    await expect(call('getMetrics', {})).resolves.toBeDefined();
    expect((await failure(call('addNote', { caseId: 'C-83911', text: 'x' }))).code).toBe('UNAVAILABLE');
    demoBackend.setSimMode('timeout');
    expect((await failure(call('getMetrics', {}))).code).toBe('TIMEOUT');
  });
});

describe('customer case requests (same contract as the live AWS case API)', () => {
  // The demo customer (Priya, CUST-104) opens a case on AU938472 first, as in the main walkthrough.
  const own = async () => {
    const r = await call('createInvestigation', { shipmentId: 'AU938472' }, 'customer', `k-open-${Math.random()}`);
    return { caseId: r.caseId };
  };
  it('shows owners their case without internal notes, and hides other customers’ cases', async () => {
    const c = await own();
    const v = await call('getCaseSummary', { caseId: c.caseId }, 'customer');
    expect(v).toMatchObject({ caseId: c.caseId, canRequestRedelivery: true });
    expect(JSON.stringify(v.history)).not.toMatch(/note/i);
    const other = CASES.find((x) => x.customerId !== 'CUST-104')!;
    expect((await failure(call('getCaseSummary', { caseId: other.caseId }, 'customer'))).code).toBe('NOT_FOUND');
  });
  it('records a redelivery request once and rejects the repeat', async () => {
    const c = await own();
    const r = await call('requestCaseRedelivery', { caseId: c.caseId }, 'customer', 'k-red-1');
    expect(r.message).toMatch(/Redelivery requested/);
    expect((await call('getCaseSummary', { caseId: c.caseId }, 'customer')).canRequestRedelivery).toBe(false);
    expect((await failure(call('requestCaseRedelivery', { caseId: c.caseId }, 'customer', 'k-red-2'))).code).toBe('CONFLICT');
    // A retry with the same key replays the first result instead of failing.
    expect(await call('requestCaseRedelivery', { caseId: c.caseId }, 'customer', 'k-red-1')).toEqual(r);
  });
  it('records an escalation request once', async () => {
    const c = await own();
    await call('requestCaseEscalation', { caseId: c.caseId, note: 'Waited too long' }, 'customer', 'k-esc-1');
    expect((await failure(call('requestCaseEscalation', { caseId: c.caseId }, 'customer', 'k-esc-2'))).code).toBe('CONFLICT');
  });
});
