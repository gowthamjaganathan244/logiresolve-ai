/**
 * Translation between the deployed LogiResolve AWS API (API Gateway 18pvkex1t4, stage v1) and the
 * app's typed contracts. Pure functions, unit-tested in src/tests/unit/live-mappers.test.ts.
 *
 * The Lambda sources aren't in this repository, so field names are read defensively from the
 * shapes the API is known or likely to return. Anything missing is reported as unavailable and
 * shown as "Not provided"; nothing is guessed. Run `npm run verify:aws` to check the mapping
 * against the real API (it reports unmapped fields).
 */
import { carrierStatus, detectExceptions, scanGap, slaRisk } from '@/lib/domain/shipments';
import type { CaseCreated } from '@/lib/api/contracts';
import type {
  CaseRequestResult,
  CaseStatus,
  CaseType,
  CustomerCase,
  ServiceLevel,
  ShipmentCaseRef,
  ShipmentRecord,
  ShipmentStatus,
  ShipmentView,
  TrackingEvent,
  VerifiedCase,
} from '@/lib/domain/types';
import { iso } from '@/lib/utilities/time';

export type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

/** Lambda proxy responses sometimes nest the payload in `body` (string) or `data`/`item`. */
export function payload(raw: unknown, ...keys: string[]): unknown {
  let v: unknown = raw;
  if (isObj(v) && typeof v.body === 'string') {
    try {
      v = JSON.parse(v.body);
    } catch {
      /* keep as is */
    }
  }
  for (const k of [...keys, 'data', 'item', 'Item'])
    if (isObj(v) && v[k] !== undefined && (isObj(v[k]) || Array.isArray(v[k]))) return v[k];
  return v;
}
export function list(raw: unknown, ...keys: string[]): Obj[] {
  const v = payload(raw, ...keys, 'items', 'Items', 'results', 'records');
  if (Array.isArray(v)) return v.filter(isObj);
  // An object holding exactly one array (an unfamiliar key such as "rows") is that list.
  const arrays = isObj(v) ? Object.values(v).filter(Array.isArray) : [];
  return arrays.length === 1 ? (arrays[0] as unknown[]).filter(isObj) : [];
}

export const str = (o: Obj, ...keys: string[]): string | undefined => {
  for (const k of keys) {
    // Accept DynamoDB-typed values ({ "S": "…" } / { "N": "1" }) as well as plain ones.
    const raw = o[k];
    const v = isObj(raw) && (typeof raw.S === 'string' || typeof raw.N === 'string') ? (raw.S ?? raw.N) : raw;
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return undefined;
};
const num = (o: Obj, ...keys: string[]): number | undefined => {
  for (const k of keys) {
    const v = typeof o[k] === 'string' ? Number(o[k]) : o[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return undefined;
};
const bool = (o: Obj, ...keys: string[]): boolean | undefined => {
  for (const k of keys) if (typeof o[k] === 'boolean') return o[k] as boolean;
  return undefined;
};
export const validDate = (s: string | undefined) => (s && !Number.isNaN(Date.parse(s)) ? s : undefined);
/** "ESCALATION_REQUESTED" → "Escalation requested". */
export const humanize = (s: string) => {
  const w = s.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
};
const stripPrefix = (s: string | undefined, prefix: string) => (s?.startsWith(prefix) ? s.slice(prefix.length) : s);

/* ---------- shipments ---------- */

const SHIP_STATUS: Record<string, ShipmentStatus> = {
  LABEL_CREATED: 'LABEL_CREATED',
  CREATED: 'LABEL_CREATED',
  PENDING: 'LABEL_CREATED',
  BOOKED: 'LABEL_CREATED',
  IN_TRANSIT: 'IN_TRANSIT',
  PICKED_UP: 'IN_TRANSIT',
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  DELIVERY_ATTEMPTED: 'DELIVERY_ATTEMPTED',
  ATTEMPTED: 'DELIVERY_ATTEMPTED',
  DELAYED: 'DELAYED',
  DELIVERY_EXCEPTION: 'EXCEPTION',
  EXCEPTION: 'EXCEPTION',
  DELIVERED: 'DELIVERED',
  RETURNED: 'RETURNED',
  RETURNED_TO_SENDER: 'RETURNED',
};
const PROGRESS: Record<ShipmentStatus, number> = {
  LABEL_CREATED: 0.05,
  IN_TRANSIT: 0.5,
  DELAYED: 0.5,
  EXCEPTION: 0.6,
  OUT_FOR_DELIVERY: 0.85,
  DELIVERY_ATTEMPTED: 0.9,
  DELIVERED: 1,
  RETURNED: 1,
};

function place(o: Obj, key: string): string | undefined {
  const v = o[key];
  if (isObj(v)) return [str(v, 'city', 'suburb', 'name'), str(v, 'state')].filter(Boolean).join(' ') || undefined;
  return str(o, key);
}
/** "Sydney NSW" → NSW; otherwise the first three letters. Derived from the API's own text. */
const placeCode = (p: string) => {
  const last = p.split(/[\s,]+/).pop() ?? '';
  return /^[A-Z]{2,3}$/.test(last)
    ? last
    : p
        .replace(/[^A-Za-z]/g, '')
        .slice(0, 3)
        .toUpperCase();
};
const placeCity = (p: string) => p.replace(/[\s,]+[A-Z]{2,3}$/, '');

/** Shipment ID of a raw record (shipmentId, trackingNumber or a SHIP#-prefixed key), upper-cased. */
export const shipmentIdOf = (o: Obj) =>
  (stripPrefix(str(o, 'shipmentId', 'shipment_id', 'trackingNumber', 'id', 'PK'), 'SHIP#') ?? '').toUpperCase();

export function mapShipment(raw: unknown, nowMs: number): ShipmentView {
  const o = payload(raw, 'shipment');
  if (!isObj(o)) throw new Error('Shipment response is not an object.');
  const shipmentId = (stripPrefix(str(o, 'shipmentId', 'shipment_id', 'trackingNumber', 'id', 'PK'), 'SHIP#') ?? '').toUpperCase();
  const backendStatus = str(o, 'status', 'shipmentStatus', 'currentStatus') ?? 'UNKNOWN';
  const status = SHIP_STATUS[backendStatus.toUpperCase()] ?? 'IN_TRANSIT';
  const serviceRaw = (
    str(o, 'serviceLevel', 'service_level', 'service', 'serviceType', 'service_type', 'deliveryService') ?? ''
  ).toUpperCase();
  const serviceLevel: ServiceLevel = serviceRaw.includes('EXPRESS') ? 'EXPRESS' : 'STANDARD';
  const origin = place(o, 'origin') ?? str(o, 'originCity', 'from');
  const destination = place(o, 'destination') ?? str(o, 'destinationCity', 'to');
  const lastScanAt = validDate(str(o, 'lastScanAt', 'lastScanTime', 'last_scan_at', 'lastScanTimestamp', 'lastScan', 'lastEventAt'));
  const expectedDelivery = validDate(
    str(o, 'expectedDelivery', 'estimatedDelivery', 'expectedDeliveryDate', 'eta', 'promisedDeliveryDate'),
  );
  const revised = validDate(
    str(
      o,
      'revisedDelivery',
      'revisedEta',
      'revisedExpectedDelivery',
      'updatedEta',
      'updatedExpectedDelivery',
      'newEta',
      'newExpectedDelivery',
    ),
  );
  const lastLocation = str(o, 'lastLocation', 'currentLocation', 'lastScanLocation', 'location');
  const carrierName = str(o, 'carrierName', 'carrier');
  const depot = str(o, 'depot', 'depotName');
  const weightKg = num(o, 'weightKg', 'weight_kg', 'weight');
  const pieces = num(o, 'pieces', 'pieceCount', 'parcels');
  const progressRaw = num(o, 'progress');

  const unavailable: NonNullable<ShipmentView['unavailable']> = [];
  if (!expectedDelivery) unavailable.push('expectedDelivery');
  if (!lastScanAt) unavailable.push('lastScanAt');
  if (!lastLocation) unavailable.push('lastLocation');
  if (weightKg === undefined || pieces === undefined) unavailable.push('parcel');
  if (!carrierName) unavailable.push('carrierName');
  if (!depot) unavailable.push('depot');
  if (!origin || !destination) unavailable.push('route');
  if (!serviceRaw) unavailable.push('service');

  const record: ShipmentRecord = {
    shipmentId,
    customerId: '',
    status,
    origin: origin ? placeCity(origin) : 'Not provided',
    originCode: origin ? placeCode(origin) : '—',
    destination: destination ? placeCity(destination) : 'Not provided',
    destCode: destination ? placeCode(destination) : '—',
    expectedDelivery: expectedDelivery ?? '',
    lastScanAt: lastScanAt ?? '',
    lastLocation: lastLocation ?? 'Not provided',
    depot: depot ?? 'Not provided',
    serviceLevel,
    carrierName: carrierName ?? '',
    weightKg: weightKg ?? 0,
    pieces: pieces ?? 0,
    progress: progressRaw !== undefined && progressRaw >= 0 && progressRaw <= 1 ? progressRaw : PROGRESS[status],
    // The live API has no address-validation signal; don't raise address exceptions it can't support.
    address: { line: '', suburb: '', state: '', postcode: '', check: { ok: true } },
  };
  const gap = lastScanAt
    ? scanGap(record, nowMs)
    : { hours: 0, thresholdHours: scanGap({ ...record, status: 'DELIVERED' }, nowMs).thresholdHours, ratio: 0, level: 'na' as const };
  // No carrier feed in the deployed backend: report it as such rather than "operating normally".
  const carrier = { ...carrierStatus(undefined, iso(nowMs)), label: 'Carrier feed not connected' };
  const exceptions = detectExceptions(record, gap, carrier, nowMs).filter(
    (e) => e.kind !== 'ADDRESS' && e.kind !== 'CARRIER' && (e.kind !== 'PAST_DUE' || !!expectedDelivery),
  );
  return {
    shipmentId: record.shipmentId,
    access: 'owner',
    status,
    backendStatus,
    origin: record.origin,
    originCode: record.originCode,
    destination: record.destination,
    destCode: record.destCode,
    expectedDelivery: record.expectedDelivery,
    lastScanAt: record.lastScanAt,
    lastLocation: record.lastLocation,
    depot: record.depot,
    serviceLevel,
    carrierName: record.carrierName,
    weightKg: record.weightKg,
    pieces: record.pieces,
    progress: record.progress,
    scanGap: gap,
    // Delivery risk needs the expected date; without one it's "Not assessed", never "On track".
    slaRisk:
      status === 'DELIVERED'
        ? 'DELIVERED'
        : status === 'RETURNED'
          ? 'RETURNED'
          : expectedDelivery
            ? slaRisk(record, gap, carrier, nowMs)
            : 'UNKNOWN',
    // Risk rules saw "OK" (no feed isn't a carrier problem); the console shows that there is no feed.
    carrier: { ...carrier, status: 'NOT_CONNECTED' },
    exceptions,
    openCaseId: null,
    openCaseType: null,
    unavailable,
    ...(revised && revised !== expectedDelivery ? { revisedDelivery: revised } : {}),
  };
}

/**
 * Tracking events from the events API. Keeps every record that has a time or a description (a
 * missing one is shown as such, never dropped), reads the common field names, nested location
 * objects and DynamoDB-typed values, and sorts newest first with undated records last.
 */
export function mapEvents(raw: unknown): TrackingEvent[] {
  return list(raw, 'events', 'trackingEvents', 'history', 'trackingHistory', 'scans')
    .map((e): TrackingEvent | null => {
      const at =
        validDate(
          str(
            e,
            'occurredAt',
            'timestamp',
            'at',
            'eventTime',
            'eventTimestamp',
            'scanTime',
            'scannedAt',
            'time',
            'createdAt',
            'eventDate',
            'date',
          ),
        ) ??
        validDate(
          str(e, 'SK')
            ?.replace(/^(EVENT|EVT)#/i, '')
            .split('#')[0],
        );
      const titleRaw = str(
        e,
        'description',
        'title',
        'eventDescription',
        'message',
        'details',
        'event',
        'eventType',
        'status',
        'eventStatus',
        'code',
      );
      const loc =
        isObj(e.location) && !('S' in e.location)
          ? place(e, 'location')
          : str(e, 'location', 'scanLocation', 'facility', 'depot', 'city', 'locationName');
      if (!at && !titleRaw) return null;
      return {
        at: at ?? '',
        title: !titleRaw ? 'Tracking update' : /^[A-Z0-9_]+$/.test(titleRaw) ? humanize(titleRaw) : titleRaw,
        location: loc ?? '',
      };
    })
    .filter((e): e is TrackingEvent => !!e)
    .sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
}

/* ---------- cases ---------- */

/** Backend case status → the app's lifecycle status (for logic). The exact backend status is kept for display. */
export function normaliseCaseStatus(backend: string): CaseStatus {
  const s = backend.toUpperCase();
  if (['RESOLVED', 'CLOSED', 'CANCELLED', 'COMPLETED'].includes(s)) return 'RESOLVED';
  if (s === 'ESCALATED') return 'ESCALATED';
  if (s === 'REOPENED') return 'REOPENED';
  if (s === 'AWAITING_APPROVAL') return 'AWAITING_APPROVAL';
  if (s === 'IN_PROGRESS' || s.endsWith('_REQUESTED') || s === 'INVESTIGATING') return 'IN_PROGRESS';
  return 'OPEN';
}
export const caseTypeOf = (t: string | undefined): CaseType => {
  const s = (t ?? '').toUpperCase();
  if (s.includes('DAMAGE')) return 'DAMAGED';
  if (s.includes('MISSING') || s.includes('LOST')) return 'MISSING';
  if (s.includes('REDELIVER')) return 'REDELIVERY';
  if (s.includes('ADDRESS')) return 'ADDRESS';
  return 'DELAY';
};
const typeLabelFor = (t: string | undefined) => (t ? humanize(t) : 'Investigation');
export const caseIdOf = (o: Obj) => stripPrefix(str(o, 'caseId', 'case_id', 'id', 'PK'), 'CASE#');

export function mapCaseRefs(raw: unknown): ShipmentCaseRef[] {
  return list(raw, 'cases')
    .map((c): ShipmentCaseRef | null => {
      const caseId = caseIdOf(c);
      if (!caseId) return null;
      const backendStatus = str(c, 'status', 'caseStatus') ?? 'OPEN';
      return {
        caseId,
        type: caseTypeOf(str(c, 'caseType', 'type', 'category')),
        status: normaliseCaseStatus(backendStatus),
        backendStatus,
        statusLabel: humanize(backendStatus),
        openedAt: validDate(str(c, 'createdAt', 'openedAt', 'created_at')) ?? '',
        nextUpdateBy: validDate(str(c, 'nextUpdateBy', 'slaDueAt')) ?? null,
        policyId: str(c, 'policyId', 'sopId') ?? '',
      };
    })
    .filter((c): c is ShipmentCaseRef => !!c)
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt));
}

const closed = (s: CaseStatus) => s === 'RESOLVED';

export function mapCustomerCase(raw: unknown): CustomerCase {
  const o = payload(raw, 'case');
  if (!isObj(o)) throw new Error('Case response is not an object.');
  const caseId = caseIdOf(o) ?? '';
  const backendStatus = str(o, 'status', 'caseStatus') ?? 'OPEN';
  const status = normaliseCaseStatus(backendStatus);
  const nested = (k: string) => (isObj(o[k]) ? (o[k] as Obj) : {});
  const redeliveryRequestedAt =
    validDate(str(o, 'redeliveryRequestedAt') ?? str(nested('redeliveryRequest'), 'requestedAt', 'createdAt')) ??
    (backendStatus.toUpperCase() === 'REDELIVERY_REQUESTED' ? (validDate(str(o, 'updatedAt')) ?? '') : null);
  const escalationRequestedAt =
    validDate(str(o, 'escalationRequestedAt') ?? str(nested('escalationRequest'), 'requestedAt', 'createdAt')) ??
    (backendStatus.toUpperCase() === 'ESCALATION_REQUESTED' ? (validDate(str(o, 'updatedAt')) ?? '') : null);
  const historyRaw = ['history', 'audit', 'auditTrail', 'events', 'timeline'].map((k) => o[k]).find(Array.isArray) as unknown[] | undefined;
  const history = (historyRaw ?? [])
    .filter(isObj)
    .map((h) => {
      const text = str(h, 'text', 'message', 'description', 'action', 'event', 'status', 'type');
      return text
        ? {
            at: validDate(str(h, 'at', 'timestamp', 'createdAt', 'time')),
            text: /^[A-Z0-9_]+$/.test(text) ? humanize(text) : text.slice(0, 200),
          }
        : null;
    })
    .filter((h): h is { at: string | undefined; text: string } => !!h)
    .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
    .slice(0, 10);
  const openedAt = validDate(str(o, 'createdAt', 'openedAt', 'created_at'));
  return {
    caseId,
    shipmentId: (stripPrefix(str(o, 'shipmentId', 'shipment_id'), 'SHIP#') ?? '').toUpperCase(),
    typeLabel: typeLabelFor(str(o, 'caseType', 'type', 'category')),
    status,
    statusLabel: humanize(backendStatus),
    backendStatus,
    reason: str(o, 'reason', 'description', 'summary'),
    openedAt,
    updatedAt: validDate(str(o, 'updatedAt', 'updated_at', 'lastUpdatedAt')),
    redeliveryRequestedAt,
    escalationRequestedAt,
    canRequestRedelivery: !closed(status) && redeliveryRequestedAt === null,
    canRequestEscalation: !closed(status) && escalationRequestedAt === null && status !== 'ESCALATED',
    history: history.length ? history : openedAt ? [{ at: openedAt, text: 'Case opened' }] : [],
  };
}

export function mapCaseCreated(raw: unknown): CaseCreated {
  const o = payload(raw, 'case');
  const caseId = isObj(o) ? caseIdOf(o) : undefined;
  if (!caseId) throw new Error('Investigation response has no case ID.');
  return { caseId, nextUpdateBy: (isObj(o) && validDate(str(o, 'nextUpdateBy', 'slaDueAt'))) || null, existing: false };
}
/** 409 bodies may name the case that already exists. */
export function caseIdFromConflict(raw: unknown): string | undefined {
  const o = payload(raw, 'case', 'existingCase');
  if (!isObj(o)) return undefined;
  const id = str(o, 'existingCaseId', 'caseId', 'openCaseId') ?? (isObj(o.existingCase) ? caseIdOf(o.existingCase as Obj) : undefined);
  return id && /^(LR|C)-[A-Za-z0-9-]{4,40}$/.test(id) ? id : undefined;
}

export function mapCaseRequest(raw: unknown, caseId: string, kind: 'redelivery' | 'escalation'): CaseRequestResult {
  const o = payload(raw, 'case');
  const backendStatus =
    (isObj(o) && str(o, 'status', 'caseStatus')) || (kind === 'redelivery' ? 'REDELIVERY_REQUESTED' : 'ESCALATION_REQUESTED');
  return {
    caseId: (isObj(o) && caseIdOf(o)) || caseId,
    status: normaliseCaseStatus(backendStatus),
    statusLabel: humanize(backendStatus),
    backendStatus,
    message:
      kind === 'redelivery'
        ? 'Redelivery requested. This records your request; the carrier hasn’t booked anything yet.'
        : 'Escalation requested. A team lead will review your case.',
  };
}

/* ---------- assistant ---------- */

const MAX_ANSWER = 4000;
/**
 * Makes the agent's answer safe to show: removes model reasoning (<thinking>…</thinking>, including
 * unclosed or split tags), unwraps server-sent-event packets and strips leftover markup.
 * React escapes the result; this only decides what text is shown.
 */
export function sanitizeAnswer(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let t = raw;
  if (/^\s*(data|event):/m.test(t)) {
    t = t
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => {
        const d = l.slice(5).trim();
        if (!d || d === '[DONE]') return '';
        try {
          const j = JSON.parse(d) as unknown;
          if (typeof j === 'string') return j;
          if (isObj(j)) return str(j, 'text', 'delta', 'content', 'answer') ?? '';
          return '';
        } catch {
          return d;
        }
      })
      .join('');
  }
  t = t
    .replace(/<(thinking|reasoning|thought)>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(thinking|reasoning|thought)>[\s\S]*$/gi, '')
    .replace(/^[\s\S]*?<\/(thinking|reasoning|thought)>/i, '')
    .replace(/<\/?[a-z_][\w-]*>/gi, '')
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return t.length > MAX_ANSWER ? t.slice(0, MAX_ANSWER).replace(/\s+\S*$/, '') + '…' : t;
}

export interface LiveAssistantReply {
  answer: string;
  verifiedCases: VerifiedCase[];
  caseStatusChecked: boolean;
  aiAnswerFiltered: boolean;
}
export function mapAssistant(raw: unknown): LiveAssistantReply {
  const o = payload(raw);
  if (!isObj(o)) throw new Error('Assistant response is not an object.');
  const verifiedCases = (Array.isArray(o.verifiedCases) ? o.verifiedCases : [])
    .filter(isObj)
    .map((c): VerifiedCase | null => {
      const caseId = caseIdOf(c);
      if (!caseId) return null;
      const status = str(c, 'status', 'caseStatus') ?? 'UNKNOWN';
      return {
        caseId,
        status,
        statusLabel: humanize(status),
        type: str(c, 'caseType', 'type'),
        updatedAt: validDate(str(c, 'updatedAt', 'createdAt')),
      };
    })
    .filter((c): c is VerifiedCase => !!c);
  return {
    answer: sanitizeAnswer(o.answer),
    verifiedCases,
    caseStatusChecked: bool(o, 'caseStatusChecked') ?? false,
    aiAnswerFiltered: bool(o, 'aiAnswerFiltered') ?? false,
  };
}
