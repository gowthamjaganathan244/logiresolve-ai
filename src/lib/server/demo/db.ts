import 'server-only';
/**
 * In-memory demonstration database. One instance per server process, kept on globalThis so the
 * route handlers and server components share it (and it survives dev-server hot reloads).
 * "Reset demo data" rebuilds it from the fixtures and restarts the demo clock.
 *
 * This is deliberately not persistent. On serverless hosting each instance has its own copy,
 * which is acceptable for a demonstration and is why live mode uses DynamoDB instead.
 */
import { CASES } from '@/data/demo/cases';
import { CONTACTS } from '@/data/demo/contacts';
import { generateHistory } from '@/data/demo/analytics';
import { CUSTOMERS, STAFF } from '@/data/demo/people';
import { CARRIER_FEED, EVENTS, SHIPMENTS } from '@/data/demo/shipments';
import { policyDoc } from '@/lib/domain/policies';
import { CASE_SLA_H } from '@/lib/domain/rules';
import type { AgentStatus, CaseRecord, ContactRecord, Customer, ShipmentRecord, StaffMember, TrackingEvent } from '@/lib/domain/types';
import { H, clock, iso } from '@/lib/utilities/time';

export type SimMode = 'none' | 'error' | 'timeout' | 'actions-timeout' | 'actions-error';

export interface PendingUpload {
  uploadId: string;
  caseId: string;
  name: string;
  type: string;
  sizeKb: number;
  by: string;
  expiresAt: number;
}

export interface DemoDb {
  shipments: Record<string, ShipmentRecord>;
  events: Record<string, TrackingEvent[]>;
  customers: Record<string, Customer>;
  staff: StaffMember[];
  carrierFeed: typeof CARRIER_FEED;
  cases: CaseRecord[];
  contacts: ContactRecord[];
  agentStatus: Record<string, AgentStatus>;
  uploads: Record<string, PendingUpload>;
  /** Assistant conversation memory per session (simulates AgentCore Memory short-term events). */
  memory: Record<string, { turns: number; intents: string[]; shipmentId: string; updatedAt: number }>;
  /** Idempotency records: key → cached response, for 24 hours of demo time. */
  idempotency: Record<string, { at: number; endpoint: string; body: unknown }>;
  seq: { case: number; act: number; claim: number; rd: number; contact: number; note: number; file: number; upload: number };
  sim: SimMode;
  createdAt: number;
}

const clone = <T>(x: T): T => structuredClone(x);

export function buildDb(): DemoDb {
  const db: DemoDb = {
    shipments: Object.fromEntries(clone(SHIPMENTS).map((s) => [s.shipmentId, s])),
    events: clone(EVENTS),
    customers: clone(CUSTOMERS),
    staff: clone(STAFF),
    carrierFeed: clone(CARRIER_FEED),
    cases: [],
    contacts: clone(CONTACTS),
    agentStatus: {},
    uploads: {},
    memory: {},
    idempotency: {},
    seq: { case: 83921, act: 600, claim: 4410, rd: 55187, contact: 7801, note: 100, file: 100, upload: 1 },
    sim: 'none',
    createdAt: Date.now(),
  };
  const history = generateHistory(db);
  const seeded = clone(CASES);
  const all = [...seeded, ...history] as Partial<CaseRecord>[];
  db.cases = all.map((c) => {
    const s = db.shipments[c.shipmentId!]!;
    const priority = c.priority!;
    const rec: CaseRecord = {
      ...(c as CaseRecord),
      customerId: c.customerId ?? s.customerId,
      depot: c.depot ?? s.depot,
      notes: c.notes ?? [],
      attachments: c.attachments ?? [],
      reopenCount: c.reopenCount ?? 0,
      aiHandled: !!c.aiHandled,
      escalated: !!c.escalated,
      resolution: c.resolution ?? null,
      action: c.action ?? null,
      slaDueAt: c.slaDueAt ?? iso(Date.parse(c.openedAt!) + CASE_SLA_H[priority] * H),
      policyId: c.policyId ?? '',
      snapshot: c.snapshot ?? { situation: '', facts: [] },
      nextUpdateBy: c.nextUpdateBy ?? null,
    };
    return rec;
  });
  return db;
}

/** Fills policy snapshots, next actions and update deadlines from the workflow rules (see backend.ts). */
export type Hydrator = (db: DemoDb) => void;

const g = globalThis as unknown as { __lrDemoDb?: DemoDb; __lrDemoHydrator?: Hydrator };

export function getDb(hydrate: Hydrator): DemoDb {
  if (!g.__lrDemoDb) {
    const db = buildDb();
    hydrate(db);
    g.__lrDemoDb = db;
  }
  return g.__lrDemoDb;
}

export function resetDb(hydrate: Hydrator): DemoDb {
  clock.reset();
  const db = buildDb();
  hydrate(db);
  g.__lrDemoDb = db;
  return db;
}

export const nextUpdateFor = (policyId: string, fromMs: number) => {
  const h = policyDoc(policyId).updateWithinH;
  return h ? iso(fromMs + h * H) : null;
};
