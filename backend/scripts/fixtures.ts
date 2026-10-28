/**
 * Development seed data, built from the demonstration fixtures in src/data/demo so dev AWS and demo
 * mode tell the same story. All timestamps are shifted so that the seed moment corresponds to the
 * demo clock's DEMO_NOW (18 Oct 2026 14:41 AEDT); the deployed Lambdas use the real clock, so the
 * scenarios read exactly as in the demo right after seeding and then age in real time.
 *
 * Only the hand-written records are seeded (26 shipments, 16 cases, 25 customers). Customer contact
 * details are already masked in the fixtures.
 */
import { CASES } from '@/data/demo/cases';
import { CUSTOMERS } from '@/data/demo/people';
import { CARRIER_FEED, EVENTS, SHIPMENTS } from '@/data/demo/shipments';
import { policyDoc } from '@/lib/domain/policies';
import { CASE_SLA_H } from '@/lib/domain/rules';
import { carrierStatus, scanGap } from '@/lib/domain/shipments';
import type { CaseRecord, Customer, ShipmentRecord, TrackingEvent } from '@/lib/domain/types';
import { WORKFLOWS } from '@/lib/domain/workflows';
import { DEMO_NOW, H, dayKey, iso } from '@/lib/utilities/time';
import type { DepotFeed } from '../core/repository';

export interface SeedData {
  shipments: ShipmentRecord[];
  events: Record<string, TrackingEvent[]>;
  feeds: Record<string, DepotFeed>;
  customers: Record<string, Customer>;
  cases: CaseRecord[];
  /** Next case number minus one. New cases start at C-83921, matching the demo scenario. */
  counterStart: number;
  shiftedBy: number;
}

const ISO_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Deep-copies `value`, moving every timestamp and calendar day forward by `offsetMs`. */
export function shiftTimes<T>(value: T, offsetMs: number): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      if (ISO_TS.test(v)) return iso(Date.parse(v) + offsetMs);
      if (ISO_DAY.test(v)) return dayKey(Date.parse(`${v}T12:00:00+11:00`) + offsetMs);
      return v;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value) as T;
}

/** Fill derived case fields exactly as the demo backend does at start-up (hydrate). */
function hydrateCase(seed: (typeof CASES)[number]): CaseRecord {
  const s = SHIPMENTS.find((x) => x.shipmentId === seed.shipmentId)!;
  const events = EVENTS[s.shipmentId] ?? [];
  const at = Date.parse(seed.openedAt) + 60_000;
  const c = { ...structuredClone(seed), customerId: seed.customerId ?? s.customerId, depot: seed.depot ?? s.depot } as CaseRecord;
  c.reopenCount ??= 0;
  c.resolution ??= null;
  c.action ??= null;
  c.notes ??= [];
  c.attachments ??= [];
  c.slaDueAt ??= iso(Date.parse(c.openedAt) + CASE_SLA_H[c.priority] * H);
  const feed = CARRIER_FEED[s.depot];
  const a = WORKFLOWS[c.type].assess({
    s,
    events,
    gap: scanGap(s, at),
    carrier: carrierStatus(feed, DEMO_NOW),
    now: at,
    audience: 'staff',
    case: c,
  });
  c.policyId ||= a.policy.id;
  if (!c.snapshot?.situation) c.snapshot = { situation: a.situation, facts: a.facts };
  if (c.status !== 'RESOLVED' && !c.nextUpdateBy) {
    const h = policyDoc(c.policyId).updateWithinH;
    c.nextUpdateBy = h ? iso(Date.parse(c.openedAt) + h * H) : null;
  }
  return c;
}

export function buildSeed(seedNowMs = Date.now()): SeedData {
  const offset = seedNowMs - Date.parse(DEMO_NOW);
  const shift = <T>(v: T) => shiftTimes(v, offset);
  return {
    shipments: shift(SHIPMENTS),
    events: shift(EVENTS),
    feeds: shift(CARRIER_FEED),
    customers: structuredClone(CUSTOMERS),
    cases: shift(CASES.map(hydrateCase)),
    counterStart: 83920,
    shiftedBy: offset,
  };
}
