import { describe, expect, it } from 'vitest';
import { mentionedDates, tidyAnswer, unknownCase, unverifiedAction, unverifiedDate } from '@/lib/server/live/answer-quality';
import { ASKS_ETA, liveAssistantResponse } from '@/lib/server/live/assistant';
import { mapAssistant, mapShipment } from '@/lib/server/live/mappers';
import { staffMetrics, staffSummary } from '@/lib/server/live/staff-mappers';

const NOW = Date.parse('2026-10-28T12:00:00+11:00');
const SHIP = {
  shipmentId: 'AU938472',
  status: 'IN_TRANSIT',
  origin: 'Sydney NSW',
  destination: 'Melbourne VIC',
  serviceLevel: 'EXPRESS',
  lastScanAt: '2026-10-26T06:00:00+11:00',
  lastLocation: 'Sydney Parcel Facility',
  expectedDelivery: '2026-10-27',
};
const CASE = { caseId: 'LR-a45e90e6c95e', status: 'ESCALATION_REQUESTED' };
const reply = (answer: string, extra: Record<string, unknown> = {}) =>
  mapAssistant({ answer, verifiedCases: [CASE], caseStatusChecked: true, aiAnswerFiltered: false, ...extra });

describe('tidyAnswer', () => {
  it('removes email framing, placeholders and citations but keeps the substance', () => {
    const raw = [
      'Subject: Your shipment AU938472',
      '',
      'Dear Customer,',
      '',
      'Thank you for reaching out to us. Your parcel is at the Sydney Parcel Facility and your case is with a team lead.',
      '',
      '**Policy reference:** DELAY-POLICY-v2 section 4.1 [1]',
      '',
      'If you have any other questions, please don’t hesitate to contact us.',
      '',
      'Best regards,',
      '[Your Name]',
      'LogiResolve Customer Support Team',
    ].join('\n');
    expect(tidyAnswer(raw)).toBe('Your parcel is at the Sydney Parcel Facility and your case is with a team lead.');
  });
  it('leaves a plain conversational answer alone', () => {
    const plain = 'Your parcel was last scanned in Sydney on Sunday. Your case is waiting for a team lead.';
    expect(tidyAnswer(plain)).toBe(plain);
  });
  it('trims long answers at a sentence boundary', () => {
    const long = Array.from({ length: 30 }, (_, i) => `Sentence number ${i} about the parcel.`).join(' ');
    const t = tidyAnswer(long);
    expect(t.length).toBeLessThanOrEqual(700);
    expect(t.endsWith('.')).toBe(true);
  });
});

describe('verified-record checks', () => {
  const shipment = mapShipment(SHIP, NOW);
  it('reads dates in the formats the model writes', () => {
    expect(mentionedDates('due 27 October, maybe Oct 30th or 2026-11-02 or 3/11')).toEqual(['10-27', '10-30', '11-2', '11-3']);
  });
  it('flags a date the records do not contain, but not the expected date or last scan', () => {
    expect(unverifiedDate('It was due on 27 October and last scanned on 26 Oct.', shipment, [], NOW)).toBe(false);
    expect(unverifiedDate('It should now arrive on 30 October.', shipment, [], NOW)).toBe(true);
    expect(unverifiedDate('It is in transit.', shipment, [], NOW)).toBe(false);
  });
  it('flags a case ID that is not one of the verified cases', () => {
    expect(unknownCase('Case LR-a45e90e6c95e is open.', [{ ...CASE, statusLabel: 'x' }])).toBe(false);
    expect(unknownCase('Case LR-zzzzzzzzzzzz is open.', [{ ...CASE, statusLabel: 'x' }])).toBe(true);
  });
});

describe('assistant answers', () => {
  const shipment = mapShipment(SHIP, NOW);
  it('recognises delivery-date questions', () => {
    for (const q of ['When can I expect my delivery?', 'what is the ETA', 'When will it arrive?', 'Will it be delivered today?'])
      expect(ASKS_ETA.test(q), q).toBe(true);
    for (const q of ['Why hasn’t my parcel moved?', 'Can I get a refund?']) expect(ASKS_ETA.test(q), q).toBe(false);
  });
  it('answers "when" from the record: original date, delay, no invented new date, case status', () => {
    const r = liveAssistantResponse(
      reply('Dear customer, your parcel will arrive on 30 October. Kind regards'),
      shipment,
      'When can I expect my delivery?',
      NOW,
    );
    expect(r.summary).toBe(
      'It was due on 27 Oct 2026, so it’s 1 day late. It hasn’t had a tracking update for 54 hours (last scan at Sydney Parcel Facility). That’s a gap in scans, not proof it has stopped. There’s no verified updated delivery date yet, so I can’t promise a new one. Your case LR-a45e90e6c95e has an escalation request on file.',
    );
    // The model's invented date never reaches the panel.
    expect(r.verified).toMatchObject({ summarySource: 'verified-records', summaryReason: 'unverified-date' });
    expect(r.verified?.agentReply).toBeUndefined();
  });
  it('uses an updated estimate only when the API returns one', () => {
    const revised = mapShipment({ ...SHIP, revisedEta: '2026-10-30' }, NOW);
    const r = liveAssistantResponse(reply('It is delayed.'), revised, 'when will it arrive', NOW);
    expect(r.summary).toMatch(/The updated estimate on record is 30 Oct 2026\./);
    expect(r.verified).toMatchObject({ summaryReason: 'eta-question', agentReply: 'It is delayed.' });
  });
  it('shows a tidied agent answer for other questions, and withholds one naming an unknown case', () => {
    const ok = liveAssistantResponse(
      reply('Hi there,\nYour parcel has had no scan since Sunday, so your case is with a team lead.\nThanks,\nLogiResolve Team'),
      shipment,
      'Why hasn’t it moved?',
      NOW,
    );
    expect(ok.summary).toBe('Your parcel has had no scan since Sunday, so your case is with a team lead.');
    expect(ok.verified?.summarySource).toBe('agent');
    const bad = liveAssistantResponse(reply('Case LR-zzzzzzzzzzzz was resolved.'), shipment, 'Why hasn’t it moved?', NOW);
    expect(bad.verified).toMatchObject({ summarySource: 'verified-records', summaryReason: 'unknown-case' });
    expect(bad.summary).not.toMatch(/LR-zzzz/);
  });
});

describe('staff summary', () => {
  const raw = {
    shipments: 5,
    cases: 2,
    openCases: 2,
    shipmentsByStatus: { IN_TRANSIT: 3, DELIVERY_EXCEPTION: 2 },
    casesByStatus: { ESCALATION_REQUESTED: 1, REDELIVERY_REQUESTED: 1 },
    generatedAt: '2026-10-28T01:00:00Z',
  };
  it('maps GET /staff/summary', () => {
    expect(staffSummary(raw)).toMatchObject({
      shipments: 5,
      cases: 2,
      openCases: 2,
      shipmentsByStatus: [
        ['In transit', 3],
        ['Delivery exception', 2],
      ],
    });
    expect(() => staffSummary({})).toThrow();
  });
  it('takes open cases from the summary and marks untracked measures instead of reporting 0 or 100%', () => {
    const m = staffMetrics({ cases: [] }, { shipments: [] }, NOW, raw);
    expect(m.openCases).toBe(2);
    expect(m.summary?.shipments).toBe(5);
    expect(m.untracked).toEqual(expect.arrayContaining(['slaBreached', 'unassigned', 'aiResolvedPct', 'priorityCases', 'avgResolutionH']));
  });
});

describe('conversation quality', () => {
  it('drops SOP citations and raw status codes but keeps the point', () => {
    expect(tidyAnswer('Under SOP-001, an Express parcel with no scan for over 24 hours can be investigated.')).toBe(
      'An Express parcel with no scan for over 24 hours can be investigated.',
    );
    expect(tidyAnswer('Your case is ESCALATION_REQUESTED (policy reference EXC-4.1).')).toBe('Your case is escalation requested.');
  });
  it('says "no tracking update" instead of claiming the parcel hasn’t moved', () => {
    expect(tidyAnswer('Your parcel hasn’t moved since Sunday and is stuck at Sydney Parcel Facility.')).toBe(
      'Your parcel hasn’t had a tracking update since Sunday and is last scanned at Sydney Parcel Facility.',
    );
  });
  it('doesn’t tell the customer to check a case the backend already checked', () => {
    const t = 'Your case is with a team lead. You can check your case status in the app at any time.';
    expect(tidyAnswer(t, { caseVerified: true })).toBe('Your case is with a team lead.');
    expect(tidyAnswer(t)).toBe(t);
  });
  it('drops filler openers', () => {
    expect(tidyAnswer('Certainly! I understand your concern about the delay. Your parcel was last scanned in Sydney.')).toBe(
      'Your parcel was last scanned in Sydney.',
    );
  });
  it('flags claimed actions and outcomes the records don’t show', () => {
    const esc = [{ caseId: 'LR-a45e90e6c95e', status: 'ESCALATION_REQUESTED', statusLabel: 'Escalation requested' }];
    expect(unverifiedAction('I’ve escalated your case to a manager.', [])).toBe(true);
    expect(unverifiedAction('Your case has been escalated.', esc)).toBe(false);
    expect(unverifiedAction('I have rescheduled the delivery for tomorrow.', esc)).toBe(true);
    expect(unverifiedAction('Your investigation has been resolved.', esc)).toBe(true);
    expect(unverifiedAction('A team lead will review your case.', esc)).toBe(false);
  });
  it('withholds a reply that claims an unbacked action and answers from the records', () => {
    const shipment = mapShipment(SHIP, NOW);
    const r = liveAssistantResponse(reply('Good news! I have rescheduled your delivery.'), shipment, 'Can you help?', NOW);
    expect(r.verified).toMatchObject({ summarySource: 'verified-records', summaryReason: 'unverified-action' });
    expect(r.summary).not.toMatch(/rescheduled/);
    expect(r.summary).toMatch(/has an escalation request on file/);
  });
});

describe('monitoring case links', () => {
  it('links each shipment to its newest open case and ignores resolved ones', async () => {
    const { openCasesByShipment } = await import('@/lib/server/live/staff-mappers');
    const m = openCasesByShipment({
      items: [
        { caseId: 'LR-old000000001', shipmentId: 'AU900001', status: 'OPEN', updatedAt: '2026-10-20T00:00:00Z' },
        { caseId: 'LR-new000000002', shipmentId: 'au900001', status: 'REDELIVERY_REQUESTED', updatedAt: '2026-10-28T00:00:00Z' },
        { caseId: 'LR-done00000003', shipmentId: 'AU900002', status: 'RESOLVED' },
      ],
    });
    expect(m.get('AU900001')).toBe('LR-new000000002');
    expect(m.has('AU900002')).toBe(false);
  });
});
