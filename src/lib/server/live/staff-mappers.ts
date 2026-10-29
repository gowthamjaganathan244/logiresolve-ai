/**
 * Staff views built from the staff API (aws/staff-api, routes /staff/*). Everything shown comes
 * from the AWS records; what the backend doesn't track (priority, SLA, assignment, sentiment,
 * AI-resolution, contact-centre data) is marked untracked or left at zero, never estimated.
 */
import type { ParsedParams } from '@/lib/api/contracts';
import { statusMap } from '@/lib/domain/status-maps';
import type {
  AnalyticsData,
  AuditEntry,
  CaseLite,
  CasePage,
  CaseView,
  DailyPoint,
  MonitoringAlert,
  MonitoringData,
  OpsMetrics,
  OpsMetricsResponse,
  ShipmentView,
  StaffSummary,
  UntrackedMetric,
  TrackingEvent,
} from '@/lib/domain/types';
import { WORKFLOWS } from '@/lib/domain/workflows';
import { dayKey, fmt, iso } from '@/lib/utilities/time';
import {
  caseIdOf,
  caseTypeOf,
  humanize,
  isObj,
  list,
  mapEvents,
  mapShipment,
  normaliseCaseStatus,
  payload,
  shipmentIdOf,
  str,
  validDate,
  type Obj,
} from './mappers';

export function staffShipment(raw: unknown, nowMs: number, openCaseId?: string | null): ShipmentView {
  const v = mapShipment(raw, nowMs);
  const o = payload(raw, 'shipment');
  const customerId = isObj(o) ? str(o, 'customerId') : undefined;
  return { ...v, access: 'staff', customerId, openCaseId: openCaseId ?? null };
}

const UNTRACKED_SLA = { state: 'ON_TRACK' as const, dueAt: '', msLeft: 0, untracked: true };

/** A priority the case record states (P1–P3 or high/medium/low); otherwise none. */
function recordedPriority(c: Obj): 'P1' | 'P2' | 'P3' | undefined {
  const p = (str(c, 'priority', 'casePriority') ?? '').toUpperCase();
  if (/^P?1$|HIGH|URGENT|CRITICAL/.test(p)) return 'P1';
  if (/^P?2$|MEDIUM|NORMAL/.test(p)) return 'P2';
  if (/^P?3$|LOW/.test(p)) return 'P3';
  return undefined;
}

export function staffCaseLite(c: Obj, ship?: ShipmentView): CaseLite {
  const backendStatus = str(c, 'status', 'caseStatus') ?? 'OPEN';
  const prio = recordedPriority(c);
  const openedAt = validDate(str(c, 'createdAt', 'openedAt')) ?? '';
  return {
    caseId: caseIdOf(c) ?? '',
    shipmentId: (str(c, 'shipmentId') ?? '').toUpperCase(),
    type: caseTypeOf(str(c, 'caseType', 'type', 'category')),
    // The CaseLite type needs a value; it's only displayed when priorityRecorded is true.
    priority: prio ?? 'P3',
    ...(prio ? { priorityRecorded: true } : {}),
    status: normaliseCaseStatus(backendStatus),
    statusLabel: humanize(backendStatus),
    depot: ship && !ship.unavailable?.includes('depot') ? ship.depot : 'Depot not provided',
    reason: str(c, 'reason', 'description', 'summary') ?? '',
    sentiment: 'neutral',
    openedAt,
    updatedAt: validDate(str(c, 'updatedAt')) ?? openedAt,
    assignee: null,
    sla: UNTRACKED_SLA,
    aiHandled: false,
    isNew: false,
    reopenCount: 0,
    customerName: str(c, 'customerId'),
    route: ship && !ship.unavailable?.includes('route') ? `${ship.origin} → ${ship.destination}` : '',
    action: null,
    untracked: true,
  };
}

/** GET /staff/cases → CasePage with the console's filters applied here. */
export function staffCasePage(raw: unknown, f: ParsedParams<'listCases'>): CasePage {
  let items = list(raw, 'cases').map((c) => staffCaseLite(c));
  const q = f.q?.toLowerCase();
  if (q) items = items.filter((c) => [c.caseId, c.shipmentId, c.reason, c.customerName ?? ''].some((x) => x.toLowerCase().includes(q)));
  if (f.status === 'ACTIVE') items = items.filter((c) => c.status !== 'RESOLVED');
  else if (f.status) items = items.filter((c) => c.status === f.status);
  if (f.type) items = items.filter((c) => c.type === f.type);
  // Priority and assignment aren't tracked: a priority filter or "assigned to me" matches nothing.
  if (f.priority || (f.assignee && f.assignee !== 'unassigned')) items = [];
  items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const offset = f.offset ?? 0;
  const limit = f.limit ?? 50;
  return { items: items.slice(offset, offset + limit), total: items.length, offset, limit };
}

/** GET /staff/cases/{caseId} → CaseView. Actions are empty: the AWS backend has no staff case actions. */
export function staffCaseView(raw: unknown, nowMs: number): CaseView {
  const top = payload(raw);
  // Either { case, audit?, shipment?, events? } or the case record itself.
  const o = isObj(top) && !isObj(top.case) && caseIdOf(top) ? { case: top } : top;
  if (!isObj(o) || !isObj(o.case)) throw new Error('Staff case response has no case.');
  const ship = isObj(o.shipment) ? staffShipment(o.shipment, nowMs) : undefined;
  const lite = staffCaseLite(o.case as Obj, ship);
  const audit: AuditEntry[] = (Array.isArray(o.audit) ? o.audit : []).filter(isObj).map((a) => {
    const text = str(a, 'text', 'message', 'description', 'action', 'event', 'status') ?? 'Updated';
    return {
      at: validDate(str(a, 'at', 'timestamp', 'createdAt')) ?? '',
      actor: str(a, 'actor', 'by', 'source') ?? 'AWS backend',
      kind: 'note',
      text: /^[A-Z0-9_]+$/.test(text) ? humanize(text) : text,
    };
  });
  const wf = WORKFLOWS[lite.type];
  const facts = [
    `Status in AWS: ${lite.statusLabel}`,
    ...(ship
      ? [`Shipment ${ship.shipmentId}: ${ship.backendStatus ? humanize(ship.backendStatus) : statusMap.ship[ship.status].label}`]
      : []),
  ];
  const shipment: ShipmentView =
    ship ?? ({ ...mapShipment({ shipmentId: lite.shipmentId, status: 'UNKNOWN' }, nowMs), access: 'staff' } satisfies ShipmentView);
  return {
    ...lite,
    customerId: str(o.case as Obj, 'customerId') ?? '',
    channel: 'Not provided',
    escalated: /ESCALAT/.test(lite.statusLabel?.toUpperCase().replace(/ /g, '_') ?? ''),
    sentimentScore: 0,
    policyId: str(o.case as Obj, 'policyId', 'sopId') ?? '',
    snapshot: { situation: lite.reason, facts },
    notes: [],
    attachments: [],
    audit: audit.length ? audit : lite.openedAt ? [{ at: lite.openedAt, actor: 'AWS backend', kind: 'note', text: 'Case opened' }] : [],
    resolution: null,
    reopenCount: 0,
    slaDueAt: '',
    nextUpdateBy: null,
    action: null,
    summary: {
      situation: lite.reason || 'No reason recorded.',
      facts,
      policy: {
        id: '',
        title: 'No policy linked',
        outcome: 'The AWS case record has no policy reference.',
        sourceLabel: 'AWS case record',
      },
      recommended: 'Staff case actions (assign, approve, resolve) aren’t available in the AWS backend yet.',
    },
    workflow: { type: lite.type, label: wf.label, steps: wf.steps, step: 0 },
    customer: { name: lite.customerName ?? 'Not provided', email: 'Not provided', phone: 'Not provided', channel: 'Not provided' },
    shipment,
    allowedTransitions: [],
  };
}

/**
 * GET /staff/shipments/{id}: either { shipment, events?, cases? } or the shipment record itself.
 * `hasEvents` / `hasCases` say whether the response carried them, so callers fetch them elsewhere if not.
 */
export function staffShipmentBundle(raw: unknown, nowMs: number) {
  const o = payload(raw);
  if (!isObj(o)) throw new Error('Staff shipment response is not an object.');
  const ship = isObj(o.shipment) ? o.shipment : str(o, 'shipmentId', 'trackingNumber', 'PK') ? o : null;
  if (!ship) throw new Error('Staff shipment response has no shipment.');
  const cases = list(o, 'cases');
  const open = cases.find((c) => normaliseCaseStatus(str(c, 'status') ?? 'OPEN') !== 'RESOLVED');
  return {
    shipment: staffShipment(ship, nowMs, open ? caseIdOf(open) : null),
    events: mapEvents({ events: o.events }) as TrackingEvent[],
    cases,
    hasEvents: Array.isArray(o.events),
    hasCases: Array.isArray(o.cases),
  };
}

/** GET /staff/shipments → monitoring view (scan gaps and exceptions derived from each record). */
/**
 * Open case per shipment from GET /staff/cases (newest first). The shipment list doesn't carry the
 * link itself on every deployment, so it's derived from the case records, the source of truth.
 */
export function openCasesByShipment(casesRaw: unknown): Map<string, string> {
  const open = new Map<string, string>();
  const rows = list(casesRaw, 'cases', 'records')
    .filter((c) => normaliseCaseStatus(str(c, 'status', 'caseStatus') ?? 'OPEN') !== 'RESOLVED')
    .sort((a, b) => String(str(b, 'updatedAt', 'createdAt') ?? '').localeCompare(String(str(a, 'updatedAt', 'createdAt') ?? '')));
  for (const c of rows) {
    const sid = str(c, 'shipmentId')?.toUpperCase();
    const id = caseIdOf(c);
    if (sid && id && !open.has(sid)) open.set(sid, id);
  }
  return open;
}

/**
 * GET /staff/shipments (+ GET /staff/cases for the case links) → monitoring view. "In network" means
 * not delivered or returned, for the summary and the depot cards alike; the table lists every status.
 */
export function staffMonitoring(raw: unknown, nowMs: number, f: ParsedParams<'listShipments'>, casesRaw?: unknown): MonitoringData {
  const fromCases = casesRaw === undefined ? null : openCasesByShipment(casesRaw);
  const all = list(raw, 'shipments').map((s) =>
    staffShipment(s, nowMs, fromCases ? (fromCases.get(shipmentIdOf(s)) ?? null) : ((str(s, 'openCaseId') as string | undefined) ?? null)),
  );
  const inNetwork = (s: ShipmentView) => s.status !== 'DELIVERED' && s.status !== 'RETURNED';
  let items = all;
  const q = f.q?.toUpperCase();
  if (q) items = items.filter((s) => s.shipmentId.includes(q));
  if (f.depot) items = items.filter((s) => s.depot === f.depot);
  if (f.risk) items = items.filter((s) => s.slaRisk === f.risk);
  if (f.service) items = items.filter((s) => s.serviceLevel === f.service);
  if (f.carrier && f.carrier !== 'NOT_CONNECTED') items = [];
  const depots = [...new Set(all.map((s) => s.depot))].map((depot) => {
    const ds = all.filter((s) => s.depot === depot && inNetwork(s));
    return {
      depot,
      total: ds.length,
      atRisk: ds.filter((s) => s.slaRisk === 'AT_RISK').length,
      breached: ds.filter((s) => s.slaRisk === 'BREACHED').length,
      carrier: (ds[0] ?? all.find((s) => s.depot === depot))!.carrier,
    };
  });
  const alerts: MonitoringAlert[] = all
    .filter((s) => s.exceptions.length)
    .map((s) => ({
      shipmentId: s.shipmentId,
      depot: s.depot,
      serviceLevel: s.serviceLevel,
      route: s.unavailable?.includes('route') ? '' : `${s.origin} → ${s.destination}`,
      openCaseId: s.openCaseId,
      signals: s.exceptions,
      severity: s.exceptions.some((e) => e.severity === 'high') ? 'high' : 'medium',
    }));
  const active = all.filter(inNetwork);
  return {
    items,
    depots,
    alerts,
    checkedAt: iso(nowMs),
    summary: {
      inNetwork: active.length,
      atRisk: all.filter((s) => s.slaRisk === 'AT_RISK').length,
      breached: all.filter((s) => s.slaRisk === 'BREACHED').length,
      alertsNoCase: alerts.filter((a) => !a.openCaseId).length,
    },
  };
}

function daily(cases: CaseLite[], nowMs: number, days: number): DailyPoint[] {
  return Array.from({ length: days }, (_, i) => {
    const t = nowMs - (days - 1 - i) * 864e5;
    const key = dayKey(t);
    return {
      key,
      label: fmt.dShort(t),
      opened: cases.filter((c) => c.openedAt && dayKey(Date.parse(c.openedAt)) === key).length,
      resolved: cases.filter((c) => c.status === 'RESOLVED' && c.updatedAt && dayKey(Date.parse(c.updatedAt)) === key).length,
      aiRate: 0,
      escRate: 0,
      avgResH: 0,
      sentiment: 0,
    };
  });
}

const tally = (xs: string[]): [string, number][] =>
  Object.entries(xs.reduce<Record<string, number>>((a, x) => ((a[x] = (a[x] ?? 0) + 1), a), {})).sort((a, b) => b[1] - a[1]);

const UNTRACKED: UntrackedMetric[] = [
  'openDelta',
  'priorityCases',
  'unassignedP1',
  'aiResolvedPct',
  'aiResolvedPct24',
  'avgResolutionH',
  'avgResolutionH24',
  'slaBreached',
  'slaDueSoon',
  'unassigned',
  'oldestUnassignedMs',
  'queuedContacts',
];

const pairs = (v: unknown): [string, number][] =>
  isObj(v)
    ? Object.entries(v)
        .filter((e): e is [string, number] => typeof e[1] === 'number')
        .map(([k, n]): [string, number] => [humanize(k), n])
        .sort((a, b) => b[1] - a[1])
    : [];
const numberIn = (o: Obj, keys: string[]): number | undefined => {
  for (const k of keys) {
    const v = typeof o[k] === 'string' && /^\d+$/.test(o[k] as string) ? Number(o[k]) : o[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (Array.isArray(v)) return v.length;
  }
  return undefined;
};
const objIn = (o: Obj, keys: string[]) => keys.map((k) => o[k]).find(isObj);

/**
 * GET /staff/summary. Accepts the common shapes (shipments / totalShipments / shipment_count …,
 * optionally nested under summary, counts or totals); throws when no shipment and case totals are found.
 */
export function staffSummary(raw: unknown): StaffSummary {
  const top = payload(raw);
  if (!isObj(top)) throw new Error('Summary is not readable.');
  const o: Obj = { ...top, ...(objIn(top, ['summary', 'counts', 'totals']) ?? {}) };
  const shipments = numberIn(o, ['shipments', 'totalShipments', 'shipmentCount', 'shipment_count', 'total_shipments']);
  const cases = numberIn(o, ['cases', 'totalCases', 'caseCount', 'case_count', 'total_cases']);
  if (shipments === undefined || cases === undefined) throw new Error('Summary is not readable.');
  return {
    shipments,
    cases,
    openCases: numberIn(o, ['openCases', 'open_cases', 'openCaseCount', 'activeCases']) ?? 0,
    shipmentsByStatus: pairs(objIn(o, ['shipmentsByStatus', 'shipments_by_status', 'shipmentStatusCounts', 'shipmentStatus'])),
    casesByStatus: pairs(objIn(o, ['casesByStatus', 'cases_by_status', 'caseStatusCounts', 'caseStatus'])),
    generatedAt: validDate(str(o, 'generatedAt', 'generated_at', 'timestamp')) ?? '',
    source: 'summary',
  };
}

/**
 * Overview numbers from real records: open cases from GET /staff/summary when given, the daily
 * chart from case dates, alerts from shipment scan gaps. Everything the backend doesn't record
 * (priority, SLA, assignment, AI resolution, resolution time, contact centre) is listed in
 * `untracked` so the console shows "Not tracked" instead of a number.
 */
export function staffMetrics(
  casesRaw: unknown,
  shipsRaw: unknown,
  nowMs: number,
  summaryRaw?: unknown,
  summaryProblem?: string,
): OpsMetricsResponse {
  const cases = list(casesRaw, 'cases').map((c) => staffCaseLite(c));
  const mon = staffMonitoring(shipsRaw, nowMs, {}, casesRaw);
  const open = cases.filter((c) => c.status !== 'RESOLVED');
  let summary: StaffSummary | undefined;
  let problem = summaryProblem;
  if (summaryRaw !== undefined)
    try {
      summary = staffSummary(summaryRaw);
    } catch {
      problem =
        'GET /staff/summary answered in a format this app doesn’t recognise, so the counts below come from the case and shipment lists.';
    }
  const m: OpsMetrics = {
    openCases: summary?.openCases ?? open.length,
    openDelta: 0,
    priorityCases: 0,
    unassignedP1: 0,
    aiResolvedPct: 0,
    aiResolvedPct24: 0,
    resolved7: cases.filter((c) => c.status === 'RESOLVED' && Date.parse(c.updatedAt) > nowMs - 7 * 864e5).length,
    avgResolutionH: 0,
    avgResolutionH24: 0,
    awaitingApproval: cases.filter((c) => c.status === 'AWAITING_APPROVAL').length,
    slaBreached: 0,
    slaDueSoon: 0,
    unassigned: 0,
    oldestUnassignedMs: 0,
    queuedContacts: 0,
    alerts: mon.summary.alertsNoCase,
    untracked: UNTRACKED,
  };
  summary ??= {
    shipments: mon.items.length,
    cases: cases.length,
    openCases: open.length,
    shipmentsByStatus: tally(mon.items.map((x) => (x.backendStatus ? humanize(x.backendStatus) : statusMap.ship[x.status].label))),
    casesByStatus: tally(cases.map((c) => c.statusLabel ?? c.status)),
    generatedAt: '',
    source: 'lists',
  };
  return { ...m, daily: daily(cases, nowMs, 7), ...(summary ? { summary } : {}), ...(problem ? { summaryProblem: problem } : {}) };
}

export function staffAnalytics(casesRaw: unknown, shipsRaw: unknown, nowMs: number, f: ParsedParams<'getAnalytics'>): AnalyticsData {
  const days = f.days ?? 7;
  const ships = staffMonitoring(shipsRaw, nowMs, {}, casesRaw).items;
  const depotOf = new Map(ships.map((s) => [s.shipmentId, s.depot]));
  let cases = list(casesRaw, 'cases').map((c) => ({
    ...staffCaseLite(c),
    depot: depotOf.get(String(c.shipmentId ?? '').toUpperCase()) ?? 'Depot not provided',
  }));
  if (f.depot) cases = cases.filter((c) => c.depot === f.depot);
  if (f.type) cases = cases.filter((c) => c.type === f.type);
  const metrics = staffMetrics({ cases: [] }, shipsRaw, nowMs);
  const open = cases.filter((c) => c.status !== 'RESOLVED').length;
  const escalations = cases.filter((c) => /escalat/i.test(c.statusLabel ?? '')).length;
  const { daily: _d, ...m } = metrics;
  return {
    rangeDays: days,
    filters: { depot: f.depot, type: f.type },
    daily: daily(cases, nowMs, days),
    byType: tally(cases.map((c) => WORKFLOWS[c.type].label)),
    byDepot: tally(cases.map((c) => c.depot)),
    byChannel: [],
    byStatus: tally(cases.map((c) => c.statusLabel ?? c.status)),
    shipmentStatus: tally(ships.map((s) => (s.backendStatus ? humanize(s.backendStatus) : statusMap.ship[s.status].label))),
    contacts: { handled: 0, queued: 0, transferred: 0, voice: 0, chat: 0 },
    total: cases.length,
    resolved: cases.length - open,
    open,
    slaBreaches: 0,
    escalations,
    escalationPct: cases.length ? Math.round((escalations / cases.length) * 100) : 0,
    aiResolved: 0,
    sentimentNet: 0,
    metrics: { ...m, openCases: open },
    untracked: ['slaBreaches', 'aiResolved', 'aiRate', 'escRate', 'avgResH', 'sentiment', 'contacts', 'byChannel'],
  };
}
