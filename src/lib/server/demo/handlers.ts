import 'server-only';
/**
 * Demo endpoint handlers: an in-memory implementation of every API contract. Business rules are
 * the shared domain modules; this file only orchestrates reads and writes on the demo database.
 * Every state change that would reach an external system in production is audited as simulated.
 */
import type { ParsedParams, Responses } from '@/lib/api/contracts';
import type { EndpointName } from '@/lib/api/endpoints';
import { fail } from '@/lib/api/result';
import { assistantRespond } from '@/lib/domain/assistant';
import { TransitionError, assertTransition, isActiveStatus } from '@/lib/domain/case-state-machine';
import { classifyIntent } from '@/lib/domain/intents';
import { computeDaily, computeOpsMetrics } from '@/lib/domain/metrics';
import { POLICIES, policyDoc } from '@/lib/domain/policies';
import { PERMS, ROLES, hasPerm } from '@/lib/domain/roles';
import {
  ATTACHMENT_TYPES,
  CASE_SLA_H,
  DAMAGE_REPORT_WINDOW_H,
  DEPOTS,
  MAX_ATTACHMENT_KB,
  REDELIVERY_WINDOW_BUSINESS_DAYS,
  RESOLUTION_CODES,
  SCAN_LIMIT_H,
  priorityFor,
} from '@/lib/domain/rules';
import { nextBusinessDays, rdLabel } from '@/lib/domain/shipments';
import { statusMap, typeLabel } from '@/lib/domain/status-maps';
import type {
  AuditEntry,
  CaseRecord,
  CaseStatus,
  CaseType,
  ContactEvent,
  ContactRecord,
  CustomerCase,
  IntegrationItem,
  ShipmentRecord,
} from '@/lib/domain/types';
import { WORKFLOWS, detectWorkflow, type OpsActionSpec } from '@/lib/domain/workflows';
import { H, dayKey, fmt, iso, mean } from '@/lib/utilities/time';
import { CARRIERS } from '@/data/demo/shipments';
import type { RequestContext } from '../types';
import { nextUpdateFor, type DemoDb } from './db';
import {
  audienceFor,
  caseLite,
  caseView,
  carrierOf,
  casesFor,
  contactLite,
  contactView,
  ctxFor,
  evs,
  now,
  openCaseFor,
  shipmentView,
  staffById,
} from './views';

const isoNow = () => iso(now());
const getS = (db: DemoDb, id: string) => db.shipments[id.toUpperCase()] ?? fail('NOT_FOUND', `Shipment ${id} not found.`);
const getC = (db: DemoDb, id: string) => db.cases.find((c) => c.caseId === id) ?? fail('NOT_FOUND', `Case ${id} not found.`);
const getCt = (db: DemoDb, id: string) => db.contacts.find((c) => c.contactId === id) ?? fail('NOT_FOUND', `Contact ${id} not found.`);
const actorName = (x: RequestContext) => x.user.name;

function audit(c: CaseRecord, actor: string, kind: AuditEntry['kind'], text: string, simulated = false) {
  c.audit.push({ at: isoNow(), actor, kind, text, simulated: simulated || undefined });
  c.updatedAt = isoNow();
}
function setStatus(c: CaseRecord, to: CaseStatus) {
  try {
    assertTransition(c.status, to);
  } catch (e) {
    if (e instanceof TransitionError) fail('CONFLICT', e.message);
    throw e;
  }
  c.status = to;
}
const mkAction = (db: DemoDb, o: OpsActionSpec) => ({
  id: 'ACT-' + db.seq.act++,
  tool: o.tool,
  label: o.label,
  risk: o.risk,
  requiresApproval: true,
  state: 'proposed' as const,
  options: o.options,
});
const contactEvent = (ct: ContactRecord, event: ContactEvent['event'], by: string, detail?: string) =>
  ct.history.push({ at: isoNow(), event, by, detail });

/** Public viewers (tracking number only) must confirm the delivery postcode before changing anything. */
function requireVerified(db: DemoDb, s: ShipmentRecord, x: RequestContext, v?: { postcode: string }) {
  if (audienceFor(x, s) !== 'public') return;
  const key = `${x.user.id}:${s.shipmentId}`;
  const fails = ((db as DemoDb & { verifyFails?: Record<string, number> }).verifyFails ??= {});
  if ((fails[key] ?? 0) >= 5) fail('RATE_LIMITED', 'Too many incorrect postcodes. Ask for a person to continue.');
  if (!v) fail('VALIDATION', 'Confirm the delivery postcode to continue.', { postcode: 'Required' });
  if (v!.postcode !== s.address.postcode) {
    fails[key] = (fails[key] ?? 0) + 1;
    fail('VALIDATION', 'That postcode doesn’t match this shipment.', { postcode: 'Doesn’t match' });
  }
}

/* ---------- case creation shared by customer, agent and monitoring paths ---------- */
function nextCaseId(db: DemoDb, s: ShipmentRecord) {
  const has = (id: string) => db.cases.some((c) => c.caseId === id);
  if (s.shipmentId === 'AU938472' && !has('C-83921')) return 'C-83921'; // the demo investigation is always C-83921
  while (db.seq.case === 83921 || has('C-' + db.seq.case)) db.seq.case++;
  return 'C-' + db.seq.case++;
}
export function createCase(
  db: DemoDb,
  s: ShipmentRecord,
  type: CaseType,
  o: { source: string; reason?: string; actor: string; extra?: Partial<CaseRecord> },
) {
  const c: CaseRecord = {
    caseId: nextCaseId(db, s),
    shipmentId: s.shipmentId,
    customerId: s.customerId,
    type,
    priority: priorityFor(type, s.serviceLevel),
    status: 'OPEN',
    depot: s.depot,
    channel: o.source,
    openedAt: isoNow(),
    updatedAt: isoNow(),
    assigneeId: null,
    aiHandled: false,
    escalated: false,
    sentimentScore: -0.2,
    notes: [],
    attachments: [],
    audit: [],
    resolution: null,
    reopenCount: 0,
    isNew: true,
    reason: '',
    policyId: '',
    snapshot: { situation: '', facts: [] },
    slaDueAt: '',
    nextUpdateBy: null,
    action: null,
    ...o.extra,
  };
  c.slaDueAt = iso(now() + CASE_SLA_H[c.priority] * H);
  const a = WORKFLOWS[type].assess(ctxFor(db, s, { case: c }));
  c.reason = o.reason || a.situation;
  c.policyId = a.policy.id;
  c.snapshot = { situation: a.situation, facts: a.facts };
  c.nextUpdateBy = nextUpdateFor(c.policyId, now());
  c.action = a.opsAction ? mkAction(db, a.opsAction) : null;
  if (c.action?.risk === 'high') setStatus(c, 'AWAITING_APPROVAL');
  c.audit.push(
    { at: isoNow(), actor: o.actor, kind: 'ai', text: `Case opened from ${o.source.toLowerCase()}: ${c.reason}` },
    { at: isoNow(), actor: 'Assistant', kind: 'ai', text: `Policy check: ${a.policy.id} ${a.policy.title}` },
  );
  if (c.action)
    c.audit.push({
      at: isoNow(),
      actor: 'Assistant',
      kind: 'tool',
      text: `Proposed: ${c.action.label}${c.action.risk === 'high' ? ' (high risk, needs an Operations Lead)' : ''}`,
    });
  db.cases.unshift(c);
  return c;
}

function bookRedelivery(db: DemoDb, s: ShipmentRecord, c: CaseRecord, date: string, actor: string) {
  const options = [...nextBusinessDays(now(), 3), 'COLLECT'];
  if (s.status !== 'DELIVERY_ATTEMPTED') fail('CONFLICT', 'Redelivery opens after a delivery attempt.');
  if (!options.includes(date)) fail('VALIDATION', `Choose one of: ${options.map(rdLabel).join(', ')}.`);
  c.redelivery = {
    reference: 'RD-' + db.seq.rd++,
    date,
    until: date === 'COLLECT' ? nextBusinessDays(now(), REDELIVERY_WINDOW_BUSINESS_DAYS)[4] : null,
  };
  (db.events[s.shipmentId] ??= []).unshift({
    at: isoNow(),
    title: date === 'COLLECT' ? `Held for collection at ${s.depot}` : `Redelivery booked for ${fmt.dow(date)}`,
    location: s.depot,
  });
  audit(c, actor, 'ok', `Booking ${c.redelivery.reference}: ${rdLabel(date)}`, true);
  return c.redelivery;
}
function advance(db: DemoDb, c: CaseRecord) {
  const s = db.shipments[c.shipmentId]!;
  const done = c.action;
  const a = WORKFLOWS[c.type].assess(ctxFor(db, s, { case: c }));
  if (a.opsAction && (!done || a.opsAction.tool !== done.tool)) {
    c.action = mkAction(db, a.opsAction);
    audit(c, 'Assistant', 'tool', `Next step proposed: ${c.action.label}`);
  }
}
/** Simulated malware scan: completes 15 seconds (demo time) after upload. Files named like EICAR test files are quarantined. */
function settleScans(c: CaseRecord) {
  for (const f of c.attachments) {
    if (f.scanStatus !== 'PENDING_SCAN' || now() - Date.parse(f.at) < 15_000) continue;
    f.scanStatus = /eicar/i.test(f.name) ? 'INFECTED' : 'CLEAN';
    audit(
      c,
      'Malware scan',
      f.scanStatus === 'CLEAN' ? 'ok' : 'warn',
      `${f.name}: ${f.scanStatus === 'CLEAN' ? 'no threats found' : 'threat found, file quarantined'}`,
      true,
    );
  }
}

/** Fills seeded cases from workflow rules so derived fields never disagree with the shipment. */
export function hydrate(db: DemoDb) {
  for (const c of db.cases) {
    const s = db.shipments[c.shipmentId]!;
    if (!c.policyId || !c.snapshot.situation) {
      const a = WORKFLOWS[c.type].assess(ctxFor(db, s, { case: c, now: Date.parse(c.openedAt) + 60e3 }));
      c.policyId ||= a.policy.id;
      if (!c.snapshot.situation) c.snapshot = { situation: a.situation, facts: a.facts };
    }
    if (c.status !== 'RESOLVED' && !c.action) {
      const a = WORKFLOWS[c.type].assess(ctxFor(db, s, { case: c }));
      c.action = a.opsAction ? mkAction(db, a.opsAction) : null;
    }
    if (c.status !== 'RESOLVED' && !c.nextUpdateBy) c.nextUpdateBy = nextUpdateFor(c.policyId, Date.parse(c.openedAt));
  }
}

const CALLBACK_WHEN = { ASAP: 0.25, IN_1H: 1, TOMORROW_AM: 0 } as const;

/** Customers only see their own cases; anyone else's case is reported as not found. */
function ownCase(db: DemoDb, caseId: string, x: RequestContext) {
  const c = getC(db, caseId);
  if (x.role === 'customer' && c.customerId !== x.user.id) fail('NOT_FOUND', `Case ${caseId} not found.`);
  return c;
}
/** Customer-facing case view: milestones only, never internal notes or audit text. */
function customerCase(c: CaseRecord): CustomerCase {
  const req = c.customerRequests ?? {};
  const closed = c.status === 'RESOLVED';
  const history = [
    { at: c.openedAt, text: 'Case opened' },
    ...(req.redelivery ? [{ at: req.redelivery, text: 'You asked for a redelivery' }] : []),
    ...(req.escalation ? [{ at: req.escalation, text: 'You asked for this case to be escalated' }] : []),
    ...(closed && c.resolution ? [{ at: c.resolution.at, text: 'Case resolved' }] : []),
  ].sort((a, b) => b.at.localeCompare(a.at));
  return {
    caseId: c.caseId,
    shipmentId: c.shipmentId,
    typeLabel: typeLabel[c.type],
    status: c.status,
    statusLabel: statusMap.case[c.status].label,
    reason: c.reason,
    openedAt: c.openedAt,
    updatedAt: c.updatedAt,
    redeliveryRequestedAt: req.redelivery ?? null,
    escalationRequestedAt: req.escalation ?? null,
    canRequestRedelivery: !closed && !req.redelivery,
    canRequestEscalation: !closed && !req.escalation && c.status !== 'ESCALATED',
    history,
  };
}
function customerRequest(db: DemoDb, caseId: string, x: RequestContext, kind: 'redelivery' | 'escalation', note?: string) {
  const c = ownCase(db, caseId, x);
  if (c.status === 'RESOLVED') fail('CONFLICT', 'This case is closed. Ask about the shipment to open a new one.');
  const req = (c.customerRequests ??= {});
  if (req[kind])
    fail(
      'CONFLICT',
      kind === 'redelivery'
        ? 'A redelivery has already been requested for this case.'
        : 'An escalation has already been requested for this case.',
    );
  if (kind === 'escalation' && c.status === 'ESCALATED') fail('CONFLICT', 'This case is already escalated.');
  req[kind] = isoNow();
  const who = x.role === 'customer' ? 'Customer' : actorName(x);
  audit(
    c,
    who,
    'human',
    kind === 'redelivery'
      ? `Redelivery requested (request only; nothing booked with the carrier)${note ? `: ${note}` : ''}`
      : `Escalation requested for team lead review${note ? `: ${note}` : ''}`,
    true,
  );
  const v = customerCase(c);
  return {
    caseId: c.caseId,
    status: v.status,
    statusLabel: v.statusLabel,
    message:
      kind === 'redelivery'
        ? 'Redelivery requested. Our team will confirm a new delivery day.'
        : 'Escalation requested. A team lead will review your case.',
  };
}

type Handlers = { [N in EndpointName]: (db: DemoDb, p: ParsedParams<N>, x: RequestContext) => Responses[N] };

export const handlers: Handlers = {
  getShipment: (db, { shipmentId }, x) => {
    const s = getS(db, shipmentId);
    return shipmentView(db, s, audienceFor(x, s));
  },
  getTrackingEvents: (db, { shipmentId }) => evs(db, getS(db, shipmentId).shipmentId),
  getCasesForShipment: (db, { shipmentId }) =>
    casesFor(db, getS(db, shipmentId).shipmentId).map((c) => ({
      caseId: c.caseId,
      type: c.type,
      status: c.status,
      openedAt: c.openedAt,
      nextUpdateBy: c.nextUpdateBy,
      policyId: c.policyId,
    })),
  getCase: (db, { caseId }) => {
    const c = getC(db, caseId);
    settleScans(c);
    return caseView(db, c);
  },
  listCases: (db, f, x) => {
    const q = (f.q ?? '').toLowerCase();
    const rows = db.cases.filter(
      (c) =>
        (!f.status || (f.status === 'ACTIVE' ? isActiveStatus(c.status) : c.status === f.status)) &&
        (!f.priority || c.priority === f.priority) &&
        (!f.type || c.type === f.type) &&
        (!f.depot || c.depot === f.depot) &&
        (!f.assignee ||
          (f.assignee === 'me' ? c.assigneeId === x.user.id : f.assignee === 'unassigned' ? !c.assigneeId : c.assigneeId === f.assignee)) &&
        (!q || `${c.caseId} ${c.shipmentId} ${c.reason} ${db.customers[c.customerId]?.name ?? ''}`.toLowerCase().includes(q)),
    );
    rows.sort(
      (a, b) =>
        Number(a.status === 'RESOLVED') - Number(b.status === 'RESOLVED') ||
        a.priority.localeCompare(b.priority) ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
    const offset = f.offset ?? 0;
    const limit = f.limit ?? 25;
    return { items: rows.slice(offset, offset + limit).map((c) => caseLite(db, c)), total: rows.length, offset, limit };
  },
  listShipments: (db, f) => {
    const all = Object.values(db.shipments)
      .filter((s) => s.status !== 'DELIVERED' && s.status !== 'RETURNED')
      .map((s) => shipmentView(db, s, 'staff'));
    const q = (f.q ?? '').toUpperCase();
    const items = all
      .filter(
        (s) =>
          (!f.depot || s.depot === f.depot) &&
          (!f.risk || s.slaRisk === f.risk) &&
          (!f.carrier || s.carrier.status === f.carrier) &&
          (!f.service || s.serviceLevel === f.service) &&
          (!q || s.shipmentId.includes(q)),
      )
      .sort((a, b) => b.scanGap.ratio - a.scanGap.ratio);
    const depots = DEPOTS.map((d) => {
      const ds = all.filter((s) => s.depot === d);
      return {
        depot: d,
        total: ds.length,
        atRisk: ds.filter((s) => s.slaRisk === 'AT_RISK').length,
        breached: ds.filter((s) => s.slaRisk === 'BREACHED').length,
        carrier: carrierOf(db, d),
      };
    });
    const alerts = all
      .filter((s) => s.exceptions.length)
      .map((s) => ({
        shipmentId: s.shipmentId,
        depot: s.depot,
        serviceLevel: s.serviceLevel,
        route: `${s.originCode} → ${s.destCode}`,
        openCaseId: s.openCaseId,
        signals: s.exceptions,
        severity: s.exceptions.some((e) => e.severity === 'high') ? ('high' as const) : ('medium' as const),
      }))
      .sort((a, b) => Number(!!a.openCaseId) - Number(!!b.openCaseId) || (a.severity === b.severity ? 0 : a.severity === 'high' ? -1 : 1));
    return {
      items,
      depots,
      alerts,
      checkedAt: isoNow(),
      summary: {
        inNetwork: all.length,
        atRisk: all.filter((s) => s.slaRisk === 'AT_RISK').length,
        breached: all.filter((s) => s.slaRisk === 'BREACHED').length,
        alertsNoCase: alerts.filter((a) => !a.openCaseId).length,
      },
    };
  },
  getMetrics: (db) => {
    const alerts = Object.values(db.shipments)
      .filter((s) => s.status !== 'DELIVERED' && s.status !== 'RETURNED')
      .map((s) => shipmentView(db, s, 'staff'))
      .filter((s) => s.exceptions.length && !s.openCaseId).length;
    return { ...computeOpsMetrics(db.cases, db.contacts, alerts, now()), daily: computeDaily(db.cases, now()) };
  },
  getAnalytics: (db, f) => {
    const days = f.days ?? 7;
    const from = now() - days * 24 * H;
    const scoped = db.cases.filter((c) => (!f.depot || c.depot === f.depot) && (!f.type || c.type === f.type));
    const recent = scoped.filter((c) => Date.parse(c.openedAt) >= from);
    const count = <T>(keys: readonly T[], fn: (k: T) => number, label: (k: T) => string = String) =>
      keys.map((k) => [label(k), fn(k)] as [string, number]);
    const shipments = Object.values(db.shipments).filter((s) => !f.depot || s.depot === f.depot);
    const contacts = db.contacts;
    const metrics = computeOpsMetrics(scoped, contacts, 0, now());
    return {
      rangeDays: days,
      filters: { depot: f.depot, type: f.type },
      daily: computeDaily(scoped, now(), days),
      byType: count(
        Object.keys(WORKFLOWS) as CaseType[],
        (t) => recent.filter((c) => c.type === t).length,
        (t) => WORKFLOWS[t].label,
      ).sort((a, b) => b[1] - a[1]),
      byDepot: count(DEPOTS, (d) => recent.filter((c) => c.depot === d).length).sort((a, b) => b[1] - a[1]),
      byChannel: count(['Chat', 'Email', 'Phone', 'Assistant', 'Monitoring'], (ch) => recent.filter((c) => c.channel === ch).length),
      byStatus: count(
        Object.keys(statusMap.case) as CaseStatus[],
        (st) => recent.filter((c) => c.status === st).length,
        (st) => statusMap.case[st].label,
      ),
      shipmentStatus: count(
        Object.keys(statusMap.ship) as ShipmentRecord['status'][],
        (st) => shipments.filter((s) => s.status === st).length,
        (st) => statusMap.ship[st].label,
      ).filter((r) => r[1]),
      contacts: {
        handled: contacts.filter((c) => ['ENDED', 'TRANSFERRED', 'ACW'].includes(c.state)).length,
        queued: contacts.filter((c) => c.state === 'QUEUED').length,
        transferred: contacts.filter((c) => c.state === 'TRANSFERRED').length,
        voice: contacts.filter((c) => c.channel === 'VOICE').length,
        chat: contacts.filter((c) => c.channel === 'CHAT').length,
      },
      total: recent.length,
      resolved: recent.filter((c) => c.status === 'RESOLVED').length,
      open: recent.filter((c) => c.status !== 'RESOLVED').length,
      slaBreaches: recent.filter((c) => (c.resolution ? Date.parse(c.resolution.at) : now()) > Date.parse(c.slaDueAt)).length,
      escalations: recent.filter((c) => c.escalated).length,
      escalationPct: +((recent.filter((c) => c.escalated).length / Math.max(1, recent.length)) * 100).toFixed(1),
      aiResolved: recent.filter((c) => c.status === 'RESOLVED' && c.aiHandled).length,
      sentimentNet: Math.round(mean(recent.map((c) => c.sentimentScore)) * 100),
      metrics,
    };
  },
  sendAssistantMessage: (db, { shipmentId, message, sessionId }, x) => {
    const s = getS(db, shipmentId);
    const key = `${sessionId ?? 'anon'}:${s.shipmentId}`;
    const mem = db.memory[key] ?? { turns: 0, intents: [], shipmentId: s.shipmentId, updatedAt: now() };
    const res = assistantRespond(ctxFor(db, s, { openCase: openCaseFor(db, s.shipmentId), audience: audienceFor(x, s) }), message, mem);
    db.memory[key] = {
      turns: mem.turns + 1,
      intents: [...mem.intents, res.intent.name].slice(-10),
      shipmentId: s.shipmentId,
      updatedAt: now(),
    };
    return res;
  },
  createInvestigation: (db, { shipmentId, type, reason, verification }, x) => {
    const s = getS(db, shipmentId);
    const t = type ?? detectWorkflow(ctxFor(db, s));
    const ex = openCaseFor(db, s.shipmentId, t);
    if (ex) return { caseId: ex.caseId, nextUpdateBy: ex.nextUpdateBy, priority: ex.priority, existing: true };
    if (x.role === 'customer') {
      requireVerified(db, s, x, verification);
      const a = WORKFLOWS[t].assess(ctxFor(db, s));
      if (a.customerAction?.tool !== 'createInvestigation') fail('CONFLICT', 'This shipment isn’t eligible for an investigation yet.');
    }
    const c = createCase(db, s, t, {
      source: x.role === 'customer' ? 'Assistant' : 'Agent',
      reason,
      actor: x.role === 'customer' ? `${db.customers[s.customerId]?.name ?? 'Customer'} (customer)` : actorName(x),
    });
    return { caseId: c.caseId, nextUpdateBy: c.nextUpdateBy, priority: c.priority, existing: false };
  },
  getCaseSummary: (db, { caseId }, x) => customerCase(ownCase(db, caseId, x)),
  requestCaseRedelivery: (db, { caseId, note }, x) => customerRequest(db, caseId, x, 'redelivery', note),
  requestCaseEscalation: (db, { caseId, note }, x) => customerRequest(db, caseId, x, 'escalation', note),
  reportDamage: (db, { shipmentId, description, photos, verification }, x) => {
    const s = getS(db, shipmentId);
    if (s.status !== 'DELIVERED') fail('CONFLICT', 'Damage can be reported once the parcel is delivered.');
    const ex = openCaseFor(db, s.shipmentId, 'DAMAGED');
    if (ex) return { caseId: ex.caseId, nextUpdateBy: ex.nextUpdateBy, existing: true };
    requireVerified(db, s, x, verification);
    const atts = photos.map((p) => ({
      id: 'F-' + db.seq.file++,
      name: p.name,
      type: p.type,
      sizeKb: p.sizeKb,
      at: isoNow(),
      by: 'Customer',
      source: 'customer' as const,
      scanStatus: 'PENDING_SCAN' as const,
    }));
    const late = (now() - Date.parse(s.lastScanAt)) / H > DAMAGE_REPORT_WINDOW_H;
    const c = createCase(db, s, 'DAMAGED', {
      source: 'Assistant',
      reason: description ? `Damage reported: ${description.slice(0, 80)}` : 'Damage reported by receiver',
      actor: 'Customer',
      extra: { attachments: atts, sentimentScore: -0.5 },
    });
    if (late) audit(c, 'Assistant', 'warn', 'Reported after the 48-hour window. A claims officer reviews first (CLM-3.3).');
    return { caseId: c.caseId, nextUpdateBy: c.nextUpdateBy, existing: false, photos: atts.length };
  },
  requestRedelivery: (db, { shipmentId, date, caseId, verification }, x) => {
    const s = getS(db, shipmentId);
    if (s.status !== 'DELIVERY_ATTEMPTED') fail('CONFLICT', 'Redelivery opens after a delivery attempt.');
    requireVerified(db, s, x, verification);
    let c = caseId ? getC(db, caseId) : openCaseFor(db, s.shipmentId, 'REDELIVERY');
    if (c && (c.status === 'RESOLVED' || c.shipmentId !== s.shipmentId)) fail('CONFLICT', 'That case can’t take a redelivery booking.');
    c ??= createCase(db, s, 'REDELIVERY', {
      source: 'Assistant',
      reason: 'Missed delivery, receiver booked a new date',
      actor: 'Customer',
    });
    const actor = x.role === 'customer' ? 'Customer' : actorName(x);
    const r = bookRedelivery(db, s, c, date, actor);
    if (c.action) c.action.state = 'completed';
    setStatus(c, 'RESOLVED');
    c.aiHandled = x.role === 'customer';
    c.resolution = {
      code: 'REDELIVERY_BOOKED',
      note: `Booked: ${rdLabel(date)}`,
      at: isoNow(),
      by: x.role === 'customer' ? 'Assistant' : actorName(x),
    };
    return { ...r, caseId: c.caseId };
  },
  requestAddressChange: (db, { shipmentId, unit, line, suburb, postcode, verification }, x) => {
    const s = getS(db, shipmentId);
    if (['OUT_FOR_DELIVERY', 'DELIVERED', 'RETURNED'].includes(s.status))
      fail('CONFLICT', 'The address can’t be changed once the parcel is out for delivery.');
    if (!line?.trim() && !unit?.trim()) fail('VALIDATION', 'Enter the unit number or street address.', { line: 'Required' });
    requireVerified(db, s, x, verification);
    const next = {
      line: `${unit ? unit.trim() + '/' : ''}${(line || s.address.line).trim().replace(/^\d+\//, '')}`,
      suburb: (suburb || s.address.suburb).trim(),
      state: s.address.state,
      postcode: (postcode || s.address.postcode).trim(),
    };
    const c =
      openCaseFor(db, s.shipmentId, 'ADDRESS') ??
      createCase(db, s, 'ADDRESS', { source: 'Assistant', reason: 'Receiver asked to change the delivery address', actor: 'Customer' });
    c.addressChange = {
      next,
      summary: `${next.line}, ${next.suburb} ${next.state} ${next.postcode}`,
      applied: false,
      requestedAt: isoNow(),
    };
    c.action = mkAction(db, { tool: 'applyAddressChange', label: 'Verify receiver and apply address change', risk: 'low' });
    if (c.status !== 'AWAITING_APPROVAL') setStatus(c, c.status === 'ESCALATED' ? 'IN_PROGRESS' : 'AWAITING_APPROVAL');
    audit(c, 'Customer', 'ai', `Address change requested: ${c.addressChange.summary}`);
    return { caseId: c.caseId, nextUpdateBy: iso(now() + 4 * H) };
  },
  requestHumanHandoff: (db, { shipmentId, messages, reason }) => {
    const s = getS(db, shipmentId);
    const last = [...messages].reverse().find((m) => m.speaker === 'CUSTOMER');
    const lex = classifyIntent(last?.text ?? '');
    const queued = db.contacts.filter((c) => c.state === 'QUEUED');
    const ex = queued.find((c) => c.shipmentId === s.shipmentId);
    if (ex) return { contactId: ex.contactId, position: queued.indexOf(ex) + 1, estWaitMin: 2, existing: true };
    const ct: ContactRecord = {
      contactId: 'CT-' + db.seq.contact++,
      channel: 'CHAT',
      queue: 'Parcel Support · Chat',
      state: 'QUEUED',
      queuedAt: isoNow(),
      customerId: s.customerId,
      shipmentId: s.shipmentId,
      handoffReason:
        reason === 'refund' ? 'POLICY_REQUIRES_HUMAN' : lex.name === 'SpeakToAgent' ? 'CUSTOMER_REQUESTED_AGENT' : 'LOW_CONFIDENCE',
      lex: {
        bot: 'ParcelHelpBot',
        version: 'v14',
        intent: lex.name === 'FallbackIntent' ? 'WhereIsMyParcel' : lex.name,
        confidence: lex.confidence,
        slots: { TrackingNumber: s.shipmentId },
      },
      transcript: messages.slice(-8).map((m) => ({ at: m.at ?? isoNow(), speaker: m.speaker, text: m.text })),
      history: [{ at: isoNow(), event: 'QUEUED', by: 'Shipment assistant' }],
    };
    db.contacts.push(ct);
    const q = queued.length + 1;
    return { contactId: ct.contactId, position: q, estWaitMin: Math.max(1, q * 2), existing: false };
  },
  approveAction: (db, { caseId, date, verified }, x) => {
    const c = getC(db, caseId);
    const s = db.shipments[c.shipmentId]!;
    const actor = actorName(x);
    if (c.status === 'RESOLVED') fail('CONFLICT', 'This case is resolved. Reopen it first.');
    const act = c.action;
    if (!act || !['proposed', 'awaiting'].includes(act.state)) return fail('CONFLICT', 'No action is waiting for approval on this case.');
    if (act.risk === 'high' && !hasPerm(x.role, 'actions.approve.high'))
      fail('FORBIDDEN', 'High-risk actions need an Operations Lead. Request approval instead.');
    if (act.tool === 'applyAddressChange' && !verified)
      fail('VALIDATION', 'Confirm you verified the receiver’s identity before applying an address change.');
    audit(c, actor, 'ok', `Approved: ${act.label}${act.tool === 'applyAddressChange' ? ' (receiver identity verified)' : ''}`);
    const customer = db.customers[c.customerId];
    switch (act.tool) {
      case 'requestDepotTrace':
        c.trace = { status: 'REQUESTED', at: isoNow() };
        audit(c, 'Depot system', 'tool', `Priority trace requested at ${s.depot}`, true);
        break;
      case 'escalateToInvestigations':
        setStatus(c, 'ESCALATED');
        c.escalated = true;
        audit(c, 'Assistant', 'warn', 'Handed to depot investigations', true);
        break;
      case 'lodgeDamageClaim':
        c.claim = { id: 'CLM-' + db.seq.claim++, status: 'LODGED', at: isoNow() };
        audit(c, 'Claims system', 'tool', `Claim ${c.claim.id} lodged for review. No payment approved.`, true);
        break;
      case 'requestEvidence':
        audit(c, 'Assistant', 'tool', 'Photo request sent to receiver by email', true);
        break;
      case 'requestAddressConfirmation':
        audit(c, 'Assistant', 'tool', `SMS sent to ${customer?.phone ?? 'the receiver'} asking to confirm the address`, true);
        break;
      case 'applyAddressChange': {
        if (!c.addressChange) fail('CONFLICT', 'There is no address change to apply.');
        const n = c.addressChange!.next;
        s.address = { ...n, check: { ok: true } };
        c.addressChange!.applied = true;
        (db.events[s.shipmentId] ??= []).unshift({ at: isoNow(), title: 'Delivery address updated', location: `${n.suburb} ${n.state}` });
        audit(c, 'Shipment system', 'tool', `Address updated to ${c.addressChange!.summary}`, true);
        break;
      }
      case 'notifyCustomer':
        audit(c, 'Assistant', 'tool', `Update sent to customer by ${customer?.channel ?? 'email'}`, true);
        c.nextUpdateBy = nextUpdateFor(c.policyId, now());
        break;
      case 'requestRedelivery':
        bookRedelivery(db, s, c, date ?? (act.options ?? nextBusinessDays(now(), 3))[0]!, actor);
        break;
    }
    act.state = 'completed';
    act.by = actor;
    act.completedAt = isoNow();
    if (['AWAITING_APPROVAL', 'OPEN', 'REOPENED'].includes(c.status)) setStatus(c, 'IN_PROGRESS');
    if (act.tool === 'requestRedelivery') {
      setStatus(c, 'RESOLVED');
      c.resolution = { code: 'REDELIVERY_BOOKED', note: '', at: isoNow(), by: actor };
    } else advance(db, c);
    return caseView(db, c);
  },
  rejectAction: (db, { caseId, reason }, x) => {
    const c = getC(db, caseId);
    if (!c.action || !['proposed', 'awaiting'].includes(c.action.state)) fail('CONFLICT', 'No action is waiting for approval.');
    c.action!.state = 'rejected';
    if (c.status === 'AWAITING_APPROVAL') setStatus(c, 'OPEN');
    audit(c, actorName(x), 'warn', `Rejected: ${c.action!.label}${reason ? `. ${reason}` : ''}`);
    return caseView(db, c);
  },
  requestApproval: (db, { caseId }, x) => {
    const c = getC(db, caseId);
    if (!c.action || c.action.state !== 'proposed') fail('CONFLICT', 'No action is waiting for approval.');
    c.action!.state = 'awaiting';
    if (['OPEN', 'REOPENED', 'IN_PROGRESS'].includes(c.status)) setStatus(c, 'AWAITING_APPROVAL');
    audit(c, actorName(x), 'human', `Asked an Operations Lead to approve: ${c.action!.label}`);
    return caseView(db, c);
  },
  escalateCase: (db, { caseId, reason }, x) => {
    const c = getC(db, caseId);
    if (c.status === 'ESCALATED') fail('CONFLICT', 'This case is already escalated.');
    setStatus(c, 'ESCALATED');
    c.escalated = true;
    audit(c, actorName(x), 'warn', `Escalated to team lead. Reason: ${reason || 'not given'}`);
    return caseView(db, c);
  },
  assignCase: (db, { caseId, assigneeId }, x) => {
    const c = getC(db, caseId);
    const me = x.user.id;
    if (c.status === 'RESOLVED') fail('CONFLICT', 'Resolved cases can’t be reassigned. Reopen it first.');
    if (!hasPerm(x.role, 'cases.assignAny') && assigneeId && assigneeId !== me)
      fail('FORBIDDEN', 'Support agents can only assign cases to themselves.');
    if (!hasPerm(x.role, 'cases.assignAny') && !assigneeId && c.assigneeId !== me)
      fail('FORBIDDEN', 'You can only unassign your own cases.');
    const st = assigneeId ? (staffById(db, assigneeId) ?? fail('VALIDATION', 'Choose a valid assignee.')) : null;
    if (st && st.role === 'admin') fail('VALIDATION', 'Cases can be assigned to agents and leads only.');
    c.assigneeId = st ? st.id : null;
    audit(c, actorName(x), 'human', st ? `Assigned to ${st.name}` : 'Unassigned');
    return caseView(db, c);
  },
  addNote: (db, { caseId, text }, x) => {
    const c = getC(db, caseId);
    c.notes.push({ id: 'N-' + db.seq.note++, at: isoNow(), by: actorName(x), text });
    c.updatedAt = isoNow();
    return caseView(db, c);
  },
  createUploadUrl: (db, { caseId, name, type, sizeKb }, x) => {
    const c = getC(db, caseId);
    if (!ATTACHMENT_TYPES.test(type)) fail('VALIDATION', 'Only JPEG, PNG, WebP or HEIC images, PDFs and text files can be attached.');
    if (sizeKb > MAX_ATTACHMENT_KB) fail('VALIDATION', 'Files must be 10 MB or smaller.');
    if (/[\\/]|\.\./.test(name)) fail('VALIDATION', 'File names can’t contain paths.');
    const uploadId = `UP-${(db.seq.upload++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const expiresAt = now() + 5 * 60_000;
    db.uploads[uploadId] = { uploadId, caseId: c.caseId, name, type, sizeKb, by: actorName(x), expiresAt };
    return { uploadId, url: null, expiresAt: iso(expiresAt), maxSizeKb: MAX_ATTACHMENT_KB };
  },
  addAttachment: (db, { caseId, uploadId }) => {
    const c = getC(db, caseId);
    const up = db.uploads[uploadId];
    if (!up || up.caseId !== c.caseId) return fail('VALIDATION', 'That upload wasn’t authorised for this case.');
    if (now() > up.expiresAt) fail('CONFLICT', 'The upload authorisation expired. Attach the file again.');
    delete db.uploads[uploadId];
    c.attachments.push({
      id: 'F-' + db.seq.file++,
      name: up.name,
      type: up.type,
      sizeKb: up.sizeKb,
      at: isoNow(),
      by: up.by,
      source: 'agent',
      scanStatus: 'PENDING_SCAN',
    });
    audit(c, up.by, 'human', `Attached ${up.name}. Malware scan pending`, true);
    return caseView(db, c);
  },
  resolveCase: (db, { caseId, code, note }, x) => {
    const c = getC(db, caseId);
    if (c.status === 'RESOLVED') fail('CONFLICT', 'This case is already resolved.');
    if (c.action && ['proposed', 'awaiting'].includes(c.action.state)) {
      c.action.state = 'rejected';
      audit(c, actorName(x), 'warn', `Closed pending action: ${c.action.label}`);
    }
    setStatus(c, 'RESOLVED');
    c.resolution = { code, note: note ?? '', at: isoNow(), by: actorName(x) };
    audit(c, actorName(x), 'ok', `Resolved: ${RESOLUTION_CODES[code]}`);
    return caseView(db, c);
  },
  reopenCase: (db, { caseId, reason }, x) => {
    const c = getC(db, caseId);
    setStatus(c, 'REOPENED');
    if (c.resolution) c.previousResolutions = [...(c.previousResolutions ?? []), c.resolution];
    c.resolution = null;
    c.reopenCount++;
    c.slaDueAt = iso(now() + CASE_SLA_H[c.priority] * H);
    c.nextUpdateBy = nextUpdateFor(c.policyId, now());
    audit(c, actorName(x), 'warn', `Reopened. Reason: ${reason}`);
    const a = WORKFLOWS[c.type].assess(ctxFor(db, db.shipments[c.shipmentId]!, { case: c }));
    c.action = a.opsAction ? mkAction(db, a.opsAction) : null;
    return caseView(db, c);
  },
  openCaseFromAlert: (db, { shipmentId }, x) => {
    const s = getS(db, shipmentId);
    const d = shipmentView(db, s, 'staff');
    if (d.openCaseId) fail('CONFLICT', `Case ${d.openCaseId} is already open for this shipment.`);
    const first = d.exceptions[0];
    if (!first) return fail('CONFLICT', 'This shipment no longer has an exception.');
    const c = createCase(db, s, first.workflow, { source: 'Monitoring', reason: `${first.title}. ${first.detail}`, actor: actorName(x) });
    return { caseId: c.caseId };
  },
  listContacts: (db) =>
    db.contacts
      .filter((c) => c.state !== 'ENDED' && c.state !== 'TRANSFERRED')
      .map((c) => contactLite(db, c))
      .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt)),
  getContactHistory: (db) =>
    db.contacts
      .filter((c) => c.state === 'ENDED' || c.state === 'TRANSFERRED')
      .map((c) => contactLite(db, c))
      .sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? '')),
  getContact: (db, { contactId }) => contactView(db, getCt(db, contactId)),
  acceptContact: (db, { contactId }, x) => {
    const ct = getCt(db, contactId);
    if (ct.state !== 'QUEUED') fail('CONFLICT', 'This contact is no longer waiting.');
    if ((db.agentStatus[x.user.id] ?? 'Available') === 'Offline')
      fail('CONFLICT', 'Set your status to Available or Busy to accept contacts.');
    ct.state = 'CONNECTED';
    ct.connectedAt = isoNow();
    ct.agentName = actorName(x);
    contactEvent(ct, 'ACCEPTED', actorName(x));
    return contactView(db, ct);
  },
  holdContact: (db, { contactId, hold }, x) => {
    const ct = getCt(db, contactId);
    if (ct.channel !== 'VOICE') fail('VALIDATION', 'Only calls can be put on hold.');
    if (!['CONNECTED', 'ON_HOLD'].includes(ct.state)) fail('CONFLICT', 'The call isn’t connected.');
    ct.state = hold ? 'ON_HOLD' : 'CONNECTED';
    contactEvent(ct, hold ? 'HELD' : 'RESUMED', actorName(x));
    return contactView(db, ct);
  },
  sendChatMessage: (db, { contactId, text }, x) => {
    const ct = getCt(db, contactId);
    if (ct.channel !== 'CHAT') fail('VALIDATION', 'Messages can only be sent on chat contacts.');
    if (ct.state !== 'CONNECTED') fail('CONFLICT', 'Accept the chat before replying.');
    ct.transcript.push({ at: isoNow(), speaker: 'AGENT', text });
    contactEvent(ct, 'MESSAGE', actorName(x));
    return contactView(db, ct);
  },
  transferContact: (db, { contactId, target }, x) => {
    const ct = getCt(db, contactId);
    if (!['CONNECTED', 'ON_HOLD'].includes(ct.state)) fail('CONFLICT', 'Accept the contact before transferring it.');
    ct.state = 'TRANSFERRED';
    ct.transfer = { target, at: isoNow() };
    ct.endedAt = isoNow();
    contactEvent(ct, 'TRANSFERRED', actorName(x), target);
    return { contactId, target, status: 'TRANSFER_REQUESTED' as const };
  },
  requestCallback: (db, { contactId, when, note }, x) => {
    const ct = getCt(db, contactId);
    if (!['CONNECTED', 'ON_HOLD'].includes(ct.state)) fail('CONFLICT', 'Accept the contact before arranging a callback.');
    const at = when === 'TOMORROW_AM' ? Date.parse(`${dayKey(now() + 24 * H)}T09:00:00+11:00`) : now() + CALLBACK_WHEN[when] * H;
    const cust = db.customers[ct.customerId];
    ct.callback = { requestedFor: iso(at), number: cust?.phone ?? 'on file', at: isoNow() };
    ct.transcript.push({ at: isoNow(), speaker: 'SYSTEM', text: `Callback arranged for ${fmt.dtShort(at)}${note ? `. ${note}` : ''}` });
    contactEvent(ct, 'CALLBACK_REQUESTED', actorName(x), fmt.dtShort(at));
    ct.state = 'ACW';
    ct.endedAt = isoNow();
    contactEvent(ct, 'ENDED', actorName(x));
    return contactView(db, ct);
  },
  endContact: (db, { contactId }, x) => {
    const ct = getCt(db, contactId);
    if (!['CONNECTED', 'ON_HOLD'].includes(ct.state)) fail('CONFLICT', 'The contact isn’t connected.');
    ct.state = 'ACW';
    ct.endedAt = isoNow();
    contactEvent(ct, 'ENDED', actorName(x));
    return contactView(db, ct);
  },
  completeWrapUp: (db, { contactId, disposition, note, caseId }, x) => {
    const ct = getCt(db, contactId);
    if (ct.state !== 'ACW') fail('CONFLICT', 'End the contact before wrapping up.');
    const c = caseId ? getC(db, caseId) : null;
    if (c && c.shipmentId !== ct.shipmentId) fail('VALIDATION', 'That case belongs to a different shipment.');
    ct.state = 'ENDED';
    ct.disposition = disposition;
    contactEvent(ct, 'WRAPPED_UP', actorName(x), `${disposition}${caseId ? ` · ${caseId}` : ''}`);
    if (c)
      audit(
        c,
        actorName(x),
        'human',
        `${ct.channel === 'VOICE' ? 'Call' : 'Chat'} ${ct.contactId} wrapped up: ${disposition}${note ? `. ${note}` : ''}`,
      );
    return { contactId, disposition };
  },
  setAgentStatus: (db, { status }, x) => {
    db.agentStatus[x.user.id] = status;
    return { status };
  },
  getAgentStatus: (db, _p, x) => ({ status: db.agentStatus[x.user.id] ?? 'Available' }),
  listStaff: (db) => db.staff.filter((s) => s.role !== 'admin').map((s) => ({ id: s.id, name: s.name, role: s.role })),
  getIntegrations: () => ({
    mode: 'demo',
    region: 'ap-southeast-2',
    items: INTEGRATIONS.map(([name, area, detail, status, envVars]) => ({
      name,
      area,
      detail,
      status,
      envVars,
      configured: envVars.length > 0 && envVars.every((v) => !!process.env[v]),
    })),
    policySettings: {
      scanLimitHours: SCAN_LIMIT_H,
      caseSlaHours: CASE_SLA_H,
      redeliveryWindowBusinessDays: REDELIVERY_WINDOW_BUSINESS_DAYS,
      damageReportWindowHours: DAMAGE_REPORT_WINDOW_H,
    },
    carriers: CARRIERS,
  }),
};

/**
 * Integration readiness. Demonstration = an in-app simulation stands in for the service.
 * Planned = no simulation; infrastructure only. Nothing is ever reported CONNECTED in demo mode,
 * even if its environment variables are set.
 */
const INTEGRATIONS: [string, string, string, IntegrationItem['status'], string[]][] = [
  [
    'Amazon Cognito',
    'Identity',
    'Simulated by the demo role switcher. Groups will map to Customer, Support Agent, Operations Lead, Admin',
    'DEMONSTRATION',
    ['COGNITO_USER_POOL_ID', 'COGNITO_CLIENT_ID'],
  ],
  [
    'API Gateway + Lambda',
    'Business API',
    'Simulated by Next.js route handlers and the in-memory demo backend',
    'DEMONSTRATION',
    ['LOGIRESOLVE_API_BASE_URL'],
  ],
  [
    'Amazon DynamoDB',
    'Data',
    'Simulated by an in-memory store. Planned single table LogiResolveCore with GSIs',
    'DEMONSTRATION',
    ['DYNAMODB_TABLE'],
  ],
  [
    'Bedrock AgentCore Runtime',
    'Assistant orchestration',
    'Simulated by deterministic rules (not model inference)',
    'DEMONSTRATION',
    ['AGENTCORE_RUNTIME_ARN'],
  ],
  [
    'AgentCore Gateway + Identity',
    'Governed tool calls',
    'Simulated: proposed actions require approval and call the demo API',
    'DEMONSTRATION',
    ['AGENTCORE_GATEWAY_URL'],
  ],
  [
    'AgentCore Memory',
    'Conversation context',
    'Simulated: last 10 intents per chat session, in memory',
    'DEMONSTRATION',
    ['AGENTCORE_MEMORY_ID'],
  ],
  [
    'Bedrock Knowledge Bases',
    'Policy retrieval',
    'Simulated: keyword match over the demo policy library',
    'DEMONSTRATION',
    ['BEDROCK_KNOWLEDGE_BASE_ID'],
  ],
  [
    'Bedrock Guardrails',
    'Safety',
    'Simulated: pattern checks for prompt attacks, payment data and other customers’ data',
    'DEMONSTRATION',
    ['BEDROCK_GUARDRAIL_ID'],
  ],
  [
    'Amazon Connect',
    'Contact centre',
    'Simulated queue, accept, hold, transfer, callback and wrap-up. No calls are placed',
    'DEMONSTRATION',
    ['CONNECT_INSTANCE_ID'],
  ],
  [
    'Amazon Lex V2',
    'Intent detection',
    'Simulated by keyword intents (ParcelHelpBot v14 naming)',
    'DEMONSTRATION',
    ['LEX_BOT_ID', 'LEX_BOT_ALIAS_ID'],
  ],
  ['Contact Lens + Amazon Comprehend', 'Sentiment', 'Simulated per-turn keyword sentiment', 'DEMONSTRATION', []],
  ['Amazon Polly', 'Voice prompts', 'Not used in demo. Connect’s built-in text-to-speech is planned first', 'PLANNED', []],
  [
    'Amazon S3 (evidence)',
    'Attachments',
    'Simulated upload authorisation and malware scan. No file leaves the browser',
    'DEMONSTRATION',
    ['EVIDENCE_BUCKET'],
  ],
  [
    'Amazon EventBridge',
    'Monitoring events',
    'Planned: scan-gap rule and case events. Demo recalculates on each request',
    'PLANNED',
    ['EVENT_BUS_NAME'],
  ],
  ['AWS Step Functions', 'Approval workflows', 'Planned only where multi-step approval is needed', 'PLANNED', []],
  ['CloudFront + WAF + Shield Standard', 'Edge security', 'Planned for public deployment', 'PLANNED', []],
  ['Amazon CloudWatch', 'Observability', 'Planned. Demo logs request IDs to the server console', 'PLANNED', []],
];

/** Exposed for tests and the admin readiness table. */
export const DEMO_INTEGRATIONS = INTEGRATIONS;
export const ROLE_PERMISSIONS = PERMS;
export const ROLE_LABELS = ROLES;
export const POLICY_LIBRARY = POLICIES;
export { policyDoc };
