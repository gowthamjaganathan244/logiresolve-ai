/**
 * In-memory Repository with the same semantics as DynamoRepository (atomic create with lock and
 * idempotency, TTL on verification failures). Used by the local contract tests and `npm run local-api`.
 */
import type { CaseRecord, CaseType, Customer, ShipmentRecord, TrackingEvent } from '@/lib/domain/types';
import type { CreateResult, DepotFeed, IdentityLink, NewCaseWrite, Repository } from './repository';
import type { SeedData } from '../scripts/fixtures';

export class MemoryRepository implements Repository {
  readonly store = 'in-memory' as const;
  shipments = new Map<string, ShipmentRecord>();
  events = new Map<string, TrackingEvent[]>();
  feeds = new Map<string, DepotFeed>();
  customers = new Map<string, Customer>();
  cases = new Map<string, CaseRecord>();
  locks = new Map<string, string>();
  identities = new Map<string, IdentityLink>();
  idem = new Map<string, { endpoint: string; body: unknown; expiresAt: number }>();
  verify = new Map<string, { failures: number; expiresAt: number }>();
  counter = 0;

  static from(seed: SeedData) {
    const r = new MemoryRepository();
    seed.shipments.forEach((s) => r.shipments.set(s.shipmentId, s));
    Object.entries(seed.events).forEach(([k, v]) =>
      r.events.set(
        k,
        [...v].sort((a, b) => b.at.localeCompare(a.at)),
      ),
    );
    Object.entries(seed.feeds).forEach(([k, v]) => r.feeds.set(k, v));
    Object.entries(seed.customers).forEach(([k, v]) => r.customers.set(k, v));
    seed.cases.forEach((c) => {
      r.cases.set(c.caseId, c);
      if (c.status !== 'RESOLVED') r.locks.set(`${c.shipmentId}#${c.type}`, c.caseId);
    });
    r.counter = seed.counterStart;
    return r;
  }

  private nowS = () => Math.floor(Date.now() / 1000);
  async getShipment(id: string) {
    return structuredClone(this.shipments.get(id) ?? null);
  }
  async listEvents(id: string) {
    return structuredClone(this.events.get(id) ?? []);
  }
  async getDepotFeed(depot: string) {
    return this.feeds.get(depot);
  }
  async getCustomer(id: string) {
    return this.customers.get(id) ?? null;
  }
  async listCasesForShipment(id: string) {
    return [...this.cases.values()].filter((c) => c.shipmentId === id).sort((a, b) => b.openedAt.localeCompare(a.openedAt));
  }
  async getCase(caseId: string) {
    return structuredClone(this.cases.get(caseId) ?? null);
  }
  async getOpenCaseId(shipmentId: string, type: CaseType) {
    return this.locks.get(`${shipmentId}#${type}`) ?? null;
  }
  async getIdentityLink(sub: string) {
    return this.identities.get(sub) ?? null;
  }
  async getIdempotent(principal: string, endpoint: string, k: string) {
    const i = this.idem.get(`${principal}#${endpoint}#${k}`);
    return i && i.expiresAt > this.nowS() ? { endpoint: i.endpoint, body: structuredClone(i.body) } : null;
  }
  async getVerificationFailures(principal: string, shipmentId: string) {
    const i = this.verify.get(`${principal}#${shipmentId}`);
    return i && i.expiresAt > this.nowS() ? i.failures : 0;
  }
  async recordVerificationFailure(principal: string, shipmentId: string, ttl: number) {
    const k = `${principal}#${shipmentId}`;
    const i = this.verify.get(k) ?? { failures: 0, expiresAt: this.nowS() + ttl };
    i.failures++;
    this.verify.set(k, i);
    return i.failures;
  }
  async nextCaseNumber() {
    return ++this.counter;
  }
  async createCase(w: NewCaseWrite): Promise<CreateResult> {
    const c = w.record;
    const idemKey = w.idempotency && `${w.idempotency.principal}#${w.idempotency.endpoint}#${w.idempotency.key}`;
    if (idemKey && this.idem.has(idemKey)) return { kind: 'idempotent-replay', body: structuredClone(this.idem.get(idemKey)!.body) };
    const lock = `${c.shipmentId}#${c.type}`;
    if (this.locks.has(lock)) return { kind: 'open-case-exists', caseId: this.locks.get(lock)! };
    if (this.cases.has(c.caseId)) throw new Error('ConditionalCheckFailed: case exists');
    this.cases.set(c.caseId, { ...structuredClone(c), audit: structuredClone(w.audit) });
    this.locks.set(lock, c.caseId);
    if (idemKey)
      this.idem.set(idemKey, {
        endpoint: w.idempotency!.endpoint,
        body: structuredClone(w.idempotency!.body),
        expiresAt: this.nowS() + w.idempotency!.ttlSeconds,
      });
    return { kind: 'created' };
  }
  async ping() {}
}
