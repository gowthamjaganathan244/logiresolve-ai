import { describe, expect, it } from 'vitest';
import {
  caseIdFromConflict,
  mapAssistant,
  mapCaseCreated,
  mapCaseRefs,
  mapCaseRequest,
  mapCustomerCase,
  mapEvents,
  mapShipment,
  normaliseCaseStatus,
  sanitizeAnswer,
} from '@/lib/server/live/mappers';
import { liveAssistantResponse } from '@/lib/server/live/assistant';

const NOW = Date.parse('2026-10-28T12:00:00+11:00');
/** Shape of the synthetic AU938472 record described for the deployed table (fields beyond these are optional). */
const AU938472 = {
  shipmentId: 'AU938472',
  customerId: 'CUST-104',
  status: 'IN_TRANSIT',
  origin: 'Sydney NSW',
  destination: 'Melbourne VIC',
  serviceLevel: 'EXPRESS',
  lastScanAt: '2026-10-26T06:00:00+11:00',
};

describe('live shipment mapping', () => {
  it('maps the known fields, derives the scan gap and marks what the API did not provide', () => {
    const v = mapShipment(AU938472, NOW);
    expect(v).toMatchObject({
      shipmentId: 'AU938472',
      status: 'IN_TRANSIT',
      backendStatus: 'IN_TRANSIT',
      origin: 'Sydney',
      originCode: 'NSW',
      destination: 'Melbourne',
      destCode: 'VIC',
      serviceLevel: 'EXPRESS',
      access: 'owner',
    });
    expect(v.scanGap.level).toBe('breach');
    expect(v.scanGap.hours).toBe(54);
    expect(v.exceptions.map((e) => e.kind)).toEqual(['SCAN_GAP']);
    expect(v.unavailable).toEqual(expect.arrayContaining(['expectedDelivery', 'parcel', 'carrierName', 'depot', 'lastLocation']));
    expect(v.carrier.label).toBe('Carrier feed not connected');
    // The customer's ID is never copied into the view.
    expect(JSON.stringify(v)).not.toContain('CUST-104');
  });

  it('accepts wrapped payloads and DynamoDB-style keys, and keeps unknown statuses visible', () => {
    const v = mapShipment(
      { body: JSON.stringify({ shipment: { PK: 'SHIP#AU938473', status: 'DELIVERY_EXCEPTION', serviceLevel: 'STANDARD' } }) },
      NOW,
    );
    expect(v.shipmentId).toBe('AU938473');
    expect(v.status).toBe('EXCEPTION');
    expect(v.backendStatus).toBe('DELIVERY_EXCEPTION');
    expect(v.unavailable).toContain('route');
    expect(v.scanGap.level).toBe('na');
    const odd = mapShipment({ shipmentId: 'AU1', status: 'HELD_AT_CUSTOMS' }, NOW);
    expect(odd.backendStatus).toBe('HELD_AT_CUSTOMS');
  });

  it('rejects non-object responses', () => {
    expect(() => mapShipment('nope', NOW)).toThrow();
  });
});

describe('live events and cases', () => {
  it('reads events from several shapes, newest first, and humanises codes', () => {
    const ev = mapEvents({
      events: [
        { timestamp: '2026-10-25T10:00:00+11:00', description: 'Picked up', location: 'Sydney NSW' },
        { SK: 'EVENT#2026-10-26T06:00:00+11:00#2', eventType: 'ARRIVED_AT_HUB', scanLocation: 'Sydney Hub' },
        { nothing: true },
      ],
    });
    expect(ev).toEqual([
      { at: '2026-10-26T06:00:00+11:00', title: 'Arrived at hub', location: 'Sydney Hub' },
      { at: '2026-10-25T10:00:00+11:00', title: 'Picked up', location: 'Sydney NSW' },
    ]);
    expect(mapEvents([])).toEqual([]);
  });

  it('keeps the backend case status and normalises it for app logic', () => {
    const refs = mapCaseRefs({
      cases: [{ caseId: 'LR-a45e90e6c95e', status: 'ESCALATION_REQUESTED', caseType: 'INVESTIGATION', createdAt: '2026-10-27T09:00:00Z' }],
    });
    expect(refs[0]).toMatchObject({
      caseId: 'LR-a45e90e6c95e',
      status: 'IN_PROGRESS',
      backendStatus: 'ESCALATION_REQUESTED',
      statusLabel: 'Escalation requested',
    });
    expect(normaliseCaseStatus('CLOSED')).toBe('RESOLVED');
    expect(normaliseCaseStatus('OPEN')).toBe('OPEN');
  });

  it('disables repeat requests the backend has already recorded', () => {
    const c = mapCustomerCase({
      case: {
        caseId: 'LR-a6761f972d71',
        shipmentId: 'AU938473',
        status: 'REDELIVERY_REQUESTED',
        updatedAt: '2026-10-27T10:00:00Z',
        createdAt: '2026-10-27T09:00:00Z',
      },
    });
    expect(c).toMatchObject({
      caseId: 'LR-a6761f972d71',
      shipmentId: 'AU938473',
      statusLabel: 'Redelivery requested',
      canRequestRedelivery: false,
      canRequestEscalation: true,
    });
    expect(c.history).toEqual([{ at: '2026-10-27T09:00:00Z', text: 'Case opened' }]);
    const esc = mapCustomerCase({ caseId: 'LR-1', status: 'ESCALATION_REQUESTED' });
    expect(esc.canRequestEscalation).toBe(false);
    expect(esc.canRequestRedelivery).toBe(true);
    const done = mapCustomerCase({ caseId: 'LR-2', status: 'RESOLVED' });
    expect(done.canRequestEscalation || done.canRequestRedelivery).toBe(false);
  });

  it('maps write results and conflict bodies', () => {
    expect(mapCaseCreated({ caseId: 'LR-abc123def456', status: 'OPEN' })).toMatchObject({ caseId: 'LR-abc123def456', existing: false });
    expect(() => mapCaseCreated({ message: 'ok' })).toThrow();
    expect(caseIdFromConflict({ message: 'Open case exists', existingCaseId: 'LR-a45e90e6c95e' })).toBe('LR-a45e90e6c95e');
    expect(caseIdFromConflict({ message: 'dup', caseId: '<script>' })).toBeUndefined();
    expect(mapCaseRequest({}, 'LR-1', 'redelivery')).toMatchObject({
      caseId: 'LR-1',
      backendStatus: 'REDELIVERY_REQUESTED',
      status: 'IN_PROGRESS',
    });
  });
});

describe('live assistant', () => {
  it('removes reasoning tags, including split and unclosed ones', () => {
    expect(sanitizeAnswer('<thinking>check tools</thinking>Your parcel is in transit.')).toBe('Your parcel is in transit.');
    expect(sanitizeAnswer('Answer first.<thinking>never shown')).toBe('Answer first.');
    expect(sanitizeAnswer('leaked tail</thinking>Clean text')).toBe('Clean text');
    expect(sanitizeAnswer('<response>Hi</response>')).toBe('Hi');
    expect(sanitizeAnswer(42)).toBe('');
  });

  it('unwraps event-stream packets instead of showing them', () => {
    const sse = 'data: "Your parcel "\n\ndata: {"text":"is in transit."}\n\ndata: [DONE]\n';
    expect(sanitizeAnswer(sse)).toBe('Your parcel is in transit.');
  });

  it('treats verifiedCases as the only case facts and proposes actions only from verified data', () => {
    const shipment = mapShipment(AU938472, NOW);
    const none = liveAssistantResponse(
      mapAssistant({
        shipmentId: 'AU938472',
        answer: 'No investigation is open, as confirmed by the tool.',
        verifiedCases: [],
        caseStatusChecked: false,
        aiAnswerFiltered: false,
      }),
      shipment,
      'Why hasn’t it moved?',
    );
    // Case status wasn't checked: no proposal, whatever the prose claims.
    expect(none.proposedAction).toBeUndefined();
    expect(none.verified).toMatchObject({ caseStatusChecked: false, cases: [] });

    const checked = liveAssistantResponse(
      mapAssistant({ answer: 'It has not moved.', verifiedCases: [], caseStatusChecked: true, aiAnswerFiltered: false }),
      shipment,
      'Why hasn’t it moved?',
    );
    expect(checked.proposedAction).toMatchObject({ tool: 'createInvestigation', requiresApproval: true });
    expect(checked.verified?.proposalSource).toBe('app-rules');
    expect(checked.facts[1]).toMatch(/No tracking scan for 54 hours/);

    const withCase = liveAssistantResponse(
      mapAssistant({
        answer: 'x',
        verifiedCases: [{ caseId: 'LR-a45e90e6c95e', status: 'ESCALATION_REQUESTED' }],
        caseStatusChecked: true,
        aiAnswerFiltered: true,
      }),
      shipment,
      'Can you redeliver it another day? Also I want a refund',
    );
    expect(withCase.proposedAction).toMatchObject({ tool: 'requestCaseRedelivery', caseId: 'LR-a45e90e6c95e' });
    expect(withCase.escalation?.reason).toMatch(/can’t promise or approve/);
    expect(withCase.verified?.answerFiltered).toBe(true);
    // An escalation that's already requested isn't proposed again.
    const again = liveAssistantResponse(
      mapAssistant({
        answer: 'x',
        verifiedCases: [{ caseId: 'LR-a45e90e6c95e', status: 'ESCALATION_REQUESTED' }],
        caseStatusChecked: true,
      }),
      shipment,
      'escalate this to a manager',
    );
    expect(again.proposedAction).toBeUndefined();
  });

  it('replaces an empty answer with facts from verified records, or a safe message when there are none', () => {
    const r = liveAssistantResponse(
      mapAssistant({ answer: '<thinking>only thoughts</thinking>', verifiedCases: [], caseStatusChecked: true }),
      null,
      'hi',
    );
    expect(r.summary).toBe('There are no cases for this shipment.');
    expect(r.verified?.summarySource).toBe('verified-records');
    expect(r.facts).toEqual([]);
    const none = liveAssistantResponse(mapAssistant({ answer: '', verifiedCases: [], caseStatusChecked: false }), null, 'hi');
    expect(none.summary).toMatch(/couldn’t answer/);
  });
});
