import { describe, expect, it } from 'vitest';
import { staffAnalytics, staffCasePage, staffCaseView, staffMetrics, staffMonitoring } from '@/lib/server/live/staff-mappers';
import { groundedSummary } from '@/lib/server/live/assistant';
import { mapAssistant, mapShipment } from '@/lib/server/live/mappers';
import { sessionFromClaims } from '@/lib/auth/session';

const NOW = Date.parse('2026-10-28T12:00:00+11:00');
const cases = {
  cases: [
    {
      caseId: 'LR-a45e90e6c95e',
      shipmentId: 'AU938472',
      caseType: 'INVESTIGATION',
      status: 'ESCALATION_REQUESTED',
      reason: 'No scan',
      createdAt: '2026-10-27T09:00:00Z',
      updatedAt: '2026-10-28T00:00:00Z',
    },
    { caseId: 'LR-a6761f972d71', shipmentId: 'AU938473', status: 'REDELIVERY_REQUESTED', createdAt: '2026-10-26T09:00:00Z' },
    {
      caseId: 'LR-000000000001',
      shipmentId: 'AU900001',
      status: 'RESOLVED',
      createdAt: '2026-10-25T09:00:00Z',
      updatedAt: '2026-10-27T09:00:00Z',
    },
  ],
};
const ships = {
  shipments: [
    {
      shipmentId: 'AU938472',
      customerId: 'CUST-104',
      status: 'IN_TRANSIT',
      serviceLevel: 'EXPRESS',
      lastScanAt: '2026-10-26T06:00:00+11:00',
      openCaseId: 'LR-a45e90e6c95e',
    },
    { shipmentId: 'AU938473', customerId: 'CUST-104', status: 'DELIVERED' },
  ],
};

describe('staff views from the staff API', () => {
  it('lists cases with the backend status, untracked priority/SLA, filters and paging', () => {
    const all = staffCasePage(cases, {});
    expect(all.total).toBe(3);
    expect(all.items[0]).toMatchObject({ caseId: 'LR-a45e90e6c95e', statusLabel: 'Escalation requested', untracked: true, assignee: null });
    expect(all.items[0]!.sla.untracked).toBe(true);
    expect(staffCasePage(cases, { status: 'ACTIVE' }).total).toBe(2);
    expect(staffCasePage(cases, { q: 'au938473' }).items.map((c) => c.caseId)).toEqual(['LR-a6761f972d71']);
    // Not tracked by the backend: filtering by them never pretends to match.
    expect(staffCasePage(cases, { priority: 'P1' }).total).toBe(0);
    expect(staffCasePage(cases, { assignee: 'me' }).total).toBe(0);
    expect(staffCasePage(cases, { limit: 1, offset: 1 }).items).toHaveLength(1);
  });

  it('builds a case view with no actions and the audit trail', () => {
    const v = staffCaseView(
      {
        case: cases.cases[0],
        audit: [{ action: 'ESCALATION_REQUESTED', timestamp: '2026-10-28T00:00:00Z' }],
        shipment: ships.shipments[0],
        events: [],
      },
      NOW,
    );
    expect(v).toMatchObject({ caseId: 'LR-a45e90e6c95e', allowedTransitions: [], action: null, escalated: true });
    expect(v.audit[0]!.text).toBe('Escalation requested');
    expect(v.shipment).toMatchObject({ access: 'staff', customerId: 'CUST-104' });
    expect(() => staffCaseView({}, NOW)).toThrow();
  });

  it('derives monitoring, metrics and analytics from the real records only', () => {
    const mon = staffMonitoring(ships, NOW, {});
    expect(mon.items).toHaveLength(2);
    expect(mon.alerts.map((a) => a.shipmentId)).toEqual(['AU938472']);
    expect(mon.summary).toMatchObject({ inNetwork: 1, alertsNoCase: 0 });
    const m = staffMetrics(cases, ships, NOW);
    expect(m).toMatchObject({ openCases: 2, slaBreached: 0, queuedContacts: 0 });
    expect(m.daily).toHaveLength(7);
    const a = staffAnalytics(cases, ships, NOW, { days: 7 });
    expect(a).toMatchObject({ total: 3, open: 2, resolved: 1, escalations: 1 });
    expect(a.byStatus).toEqual(expect.arrayContaining([['Escalation requested', 1]]));
  });
});

describe('assistant summary from verified records', () => {
  it('states only shipment and case facts when the agent answer was withheld', () => {
    const s = mapShipment(ships.shipments[0], NOW);
    const text = groundedSummary(
      s,
      mapAssistant({
        answer: '',
        verifiedCases: [{ caseId: 'LR-a45e90e6c95e', status: 'ESCALATION_REQUESTED' }],
        caseStatusChecked: true,
        aiAnswerFiltered: true,
      }),
    );
    expect(text).toMatch(/^Shipment AU938472 is in transit\./);
    expect(text).toMatch(/54 hours ago, which is over the 24-hour Express limit/);
    expect(text).toMatch(/Your case LR-a45e90e6c95e has an escalation request on file\./);
    expect(groundedSummary(null, mapAssistant({ answer: '', verifiedCases: [], caseStatusChecked: false }))).toBe(
      'Case status wasn’t checked for this question.',
    );
  });
});

describe('role selection', () => {
  const claims = (groups: string[]) => ({ sub: 's', iss: 'i', aud: 'a', token_use: 'id' as const, exp: 0, 'cognito:groups': groups });
  const ALL = ['logiresolve-customers', 'logiresolve-support-agents', 'logiresolve-operations-leads', 'logiresolve-administrators'];
  it('honours a requested role only when the verified groups grant it', () => {
    expect(sessionFromClaims(claims(ALL), 't', 'customer')).toMatchObject({
      role: 'customer',
      allowedRoles: ['customer', 'agent', 'lead', 'admin'],
    });
    expect(sessionFromClaims(claims(ALL), 't', 'agent').role).toBe('agent');
    expect(sessionFromClaims(claims(['logiresolve-customers']), 't', 'admin').role).toBe('customer');
    expect(sessionFromClaims(claims(['logiresolve-support-agents']), 't').role).toBe('agent');
  });
});
