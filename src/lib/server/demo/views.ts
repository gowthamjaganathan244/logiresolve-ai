import 'server-only';
/** Read models (DTOs) for the demo backend. Applies privacy rules: what a viewer may see depends on who they are. */
import { WORKFLOWS, detectWorkflow, type WorkflowContext } from '@/lib/domain/workflows';
import { CASE_TRANSITIONS } from '@/lib/domain/case-state-machine';
import { HANDOFF_LABEL, RESOLUTION_CODES, SLA_DUE_SOON_MS } from '@/lib/domain/rules';
import { INTENT_WORKFLOW, overallSentiment, scoreSentiment, sentimentLabel } from '@/lib/domain/intents';
import { policy } from '@/lib/domain/policies';
import { carrierStatus, detectExceptions, scanGap, slaRisk } from '@/lib/domain/shipments';
import type {
  Audience,
  CarrierStatus,
  CaseLite,
  CaseRecord,
  CaseSla,
  CaseType,
  CaseView,
  ContactLite,
  ContactRecord,
  ContactView,
  ShipmentRecord,
  ShipmentView,
} from '@/lib/domain/types';
import { DEMO_NOW, H, clock, fmt, mean } from '@/lib/utilities/time';
import type { RequestContext } from '../types';
import type { DemoDb } from './db';

export const now = () => clock.now();
export const evs = (db: DemoDb, id: string) => db.events[id] ?? [];
export const carrierOf = (db: DemoDb, depot: string): CarrierStatus => carrierStatus(db.carrierFeed[depot], DEMO_NOW);
export const casesFor = (db: DemoDb, sid: string) => db.cases.filter((c) => c.shipmentId === sid);
export const openCaseFor = (db: DemoDb, sid: string, type?: CaseType) =>
  db.cases.find((c) => c.shipmentId === sid && c.status !== 'RESOLVED' && (!type || c.type === type)) ?? null;
export const staffById = (db: DemoDb, id: string | null | undefined) => db.staff.find((s) => s.id === id) ?? null;

export const ctxFor = (db: DemoDb, s: ShipmentRecord, extra: Partial<WorkflowContext> = {}): WorkflowContext => ({
  s,
  events: evs(db, s.shipmentId),
  gap: scanGap(s, extra.now ?? now()),
  carrier: carrierOf(db, s.depot),
  now: now(),
  audience: 'staff',
  ...extra,
});

/** Staff see everything; the shipment's own customer sees their details; anyone else sees the public view. */
export const audienceFor = (ctx: Pick<RequestContext, 'role' | 'user'>, s: ShipmentRecord): Audience =>
  ctx.role !== 'customer' ? 'staff' : s.customerId === ctx.user.id ? 'owner' : 'public';

export function shipmentView(db: DemoDb, s: ShipmentRecord, audience: Audience, demoHints = true): ShipmentView {
  const t = now();
  const gap = scanGap(s, t);
  const carrier = carrierOf(db, s.depot);
  const cs = casesFor(db, s.shipmentId);
  let exceptions = detectExceptions(s, gap, carrier, t);
  if (cs.some((c) => c.redelivery)) exceptions = exceptions.filter((e) => e.kind !== 'ATTEMPT');
  const oc = cs.find((c) => c.status !== 'RESOLVED');
  const view: ShipmentView = {
    shipmentId: s.shipmentId,
    access: audience,
    status: s.status,
    origin: s.origin,
    originCode: s.originCode,
    destination: s.destination,
    destCode: s.destCode,
    expectedDelivery: s.expectedDelivery,
    lastScanAt: s.lastScanAt,
    lastLocation: s.lastLocation,
    depot: s.depot,
    serviceLevel: s.serviceLevel,
    carrierName: s.carrierName,
    weightKg: s.weightKg,
    pieces: s.pieces,
    progress: s.progress,
    pod: s.pod && (audience === 'public' ? { ...s.pod, signedBy: s.pod.signedBy ? 'the receiver' : undefined } : s.pod),
    scanGap: gap,
    slaRisk: slaRisk(s, gap, carrier, t),
    carrier,
    exceptions,
    openCaseId: oc?.caseId ?? null,
    openCaseType: oc?.type ?? null,
  };
  if (audience !== 'public') Object.assign(view, { address: s.address, customerRef: s.customerRef, declaredValue: s.declaredValue });
  if (audience === 'staff') Object.assign(view, { customer: db.customers[s.customerId], customerId: s.customerId });
  if (audience === 'public' && demoHints) view.demoVerificationHint = `Demo only: the delivery postcode is ${s.address.postcode}.`;
  return view;
}

export function slaOf(c: CaseRecord): CaseSla {
  const due = Date.parse(c.slaDueAt);
  if (c.status === 'RESOLVED' && c.resolution)
    return { state: Date.parse(c.resolution.at) <= due ? 'MET' : 'MISSED', dueAt: c.slaDueAt, msLeft: 0 };
  const left = due - now();
  return { state: left < 0 ? 'BREACHED' : left < SLA_DUE_SOON_MS ? 'DUE_SOON' : 'ON_TRACK', dueAt: c.slaDueAt, msLeft: left };
}

export function caseLite(db: DemoDb, c: CaseRecord): CaseLite {
  const a = staffById(db, c.assigneeId);
  const s = db.shipments[c.shipmentId]!;
  return {
    caseId: c.caseId,
    shipmentId: c.shipmentId,
    type: c.type,
    priority: c.priority,
    status: c.status,
    depot: c.depot,
    reason: c.reason,
    sentiment: sentimentLabel(c.sentimentScore),
    openedAt: c.openedAt,
    updatedAt: c.updatedAt,
    assignee: a ? { id: a.id, name: a.name } : null,
    sla: slaOf(c),
    aiHandled: c.aiHandled,
    isNew: !!c.isNew,
    reopenCount: c.reopenCount,
    customerName: db.customers[c.customerId]?.name,
    route: `${s.originCode} → ${s.destCode}`,
    action: c.action ? { label: c.action.label, state: c.action.state, risk: c.action.risk, tool: c.action.tool } : null,
  };
}

export function caseView(db: DemoDb, c: CaseRecord): CaseView {
  const s = db.shipments[c.shipmentId]!;
  const wf = WORKFLOWS[c.type];
  let summary: CaseView['summary'];
  let step: number;
  if (c.status === 'RESOLVED' && c.resolution) {
    step = wf.steps.length - 1;
    summary = {
      situation: `${c.snapshot.situation} Resolved ${fmt.dt(c.resolution.at)}: ${RESOLUTION_CODES[c.resolution.code]}.`,
      facts: c.snapshot.facts,
      policy: policy(c.policyId as Parameters<typeof policy>[0]),
      recommended: 'No further action.',
    };
  } else {
    const a = wf.assess(ctxFor(db, s, { case: c }));
    step = a.step;
    summary = { situation: a.situation, facts: a.facts, policy: a.policy, recommended: a.recommended };
  }
  const { assigneeId: _a, isNew: _n, ...rest } = structuredClone(c);
  return {
    ...rest,
    ...caseLite(db, c),
    // Full action (including redelivery date options), not the list summary.
    action: rest.action,
    summary,
    workflow: { type: c.type, label: wf.label, steps: wf.steps, step },
    customer: db.customers[c.customerId]!,
    shipment: shipmentView(db, s, 'staff'),
    allowedTransitions: CASE_TRANSITIONS[c.status],
  };
}

const INTENT_GOAL: Record<string, (ct: ContactRecord) => string> = {
  WhereIsMyParcel: (ct) => `Find out why ${ct.shipmentId} hasn’t moved`,
  MissingParcel: (ct) => `Locate missing parcel ${ct.shipmentId}`,
  ReportDamage: (ct) =>
    `Claim for damaged parcel ${ct.shipmentId}${ct.lex.slots.DamageType ? ` (${ct.lex.slots.DamageType.toLowerCase()})` : ''}`,
  UpdateAddress: (ct) =>
    `Change the delivery address for ${ct.shipmentId}${ct.lex.slots.UnitNumber ? `, add unit ${ct.lex.slots.UnitNumber}` : ''}`,
  ScheduleRedelivery: (ct) => `Rebook delivery for ${ct.shipmentId}${ct.lex.slots.PreferredDay ? ` on ${ct.lex.slots.PreferredDay}` : ''}`,
  RequestRefund: (ct) => `Ask about a refund for ${ct.shipmentId}`,
  SpeakToAgent: (ct) => `Speak with a person about ${ct.shipmentId}`,
  FallbackIntent: (ct) => `General enquiry about ${ct.shipmentId}`,
};

const sentimentOf = (ct: ContactRecord) => {
  const scores = ct.transcript.filter((u) => u.speaker === 'CUSTOMER').map((u) => scoreSentiment(u.text).score);
  const overall = mean(scores);
  return { scores, sentiment: { score: +overall.toFixed(2), label: overallSentiment(overall) } };
};

export function contactLite(db: DemoDb, ct: ContactRecord): ContactLite {
  return {
    contactId: ct.contactId,
    channel: ct.channel,
    queue: ct.queue,
    state: ct.state,
    queuedAt: ct.queuedAt,
    connectedAt: ct.connectedAt,
    endedAt: ct.endedAt ?? ct.transfer?.at,
    customerName: db.customers[ct.customerId]?.name,
    shipmentId: ct.shipmentId,
    intent: ct.lex.intent,
    sentiment: sentimentOf(ct).sentiment,
    agent: ct.agentName ?? null,
    disposition: ct.disposition,
    transferTarget: ct.transfer?.target,
  };
}

export function contactView(db: DemoDb, ct: ContactRecord): ContactView {
  const s = db.shipments[ct.shipmentId]!;
  const cust = db.customers[ct.customerId]!;
  const { scores } = sentimentOf(ct);
  const ctx = ctxFor(db, s);
  const oc = openCaseFor(db, s.shipmentId);
  const type: CaseType = INTENT_WORKFLOW[ct.lex.intent] ?? (oc ? oc.type : detectWorkflow(ctx));
  const caseForType = openCaseFor(db, s.shipmentId, type);
  const a = WORKFLOWS[type].assess({ ...ctx, case: caseForType });
  const overall = mean(scores);
  return {
    ...structuredClone(ct),
    ...contactLite(db, ct),
    transcript: ct.transcript.map((u) => ({ ...u, sentiment: u.speaker === 'CUSTOMER' ? scoreSentiment(u.text) : null })),
    sentimentTrend: scores,
    customer: cust,
    shipment: shipmentView(db, s, 'staff'),
    events: evs(db, s.shipmentId).slice(0, 4),
    cases: casesFor(db, s.shipmentId).map((c) => caseLite(db, c)),
    handoff: {
      reason: HANDOFF_LABEL[ct.handoffReason],
      goal: (INTENT_GOAL[ct.lex.intent] ?? INTENT_GOAL.FallbackIntent!)(ct),
      botActions: [
        `Identified ${s.shipmentId} from ${ct.channel === 'VOICE' ? 'speech' : 'chat'} (${ct.lex.intent}, ${Math.round(ct.lex.confidence * 100)}% confidence)`,
        `Checked tracking: ${a.facts[0]}`,
        `Matched policy ${a.policy.id}: ${a.policy.title}`,
        caseForType
          ? `Found open case ${caseForType.caseId}`
          : oc
            ? `Found open case ${oc.caseId} (${WORKFLOWS[oc.type].label.toLowerCase()})`
            : 'No open case for this shipment',
      ],
      nextStep: caseForType?.action && caseForType.action.state !== 'completed' ? caseForType.action.label : a.recommended,
      tone:
        overall <= -0.3
          ? 'Customer is frustrated. Acknowledge the wait before explaining next steps.'
          : overall >= 0.3
            ? 'Customer is calm.'
            : 'Customer is neutral.',
      workflowType: type,
      workflowLabel: WORKFLOWS[type].label,
      policy: a.policy,
      caseId: caseForType?.caseId ?? null,
      canCreateCase: !caseForType,
    },
  };
}

export const hoursSince = (at: string) => (now() - Date.parse(at)) / H;
