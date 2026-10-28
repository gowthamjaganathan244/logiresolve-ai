import type { AuditEntry, CaseRecord, CaseType, Customer, ShipmentRecord, TrackingEvent } from '@/lib/domain/types';

export interface DepotFeed {
  status: 'CONGESTION' | 'WEATHER_HOLD' | 'FEED_DELAYED';
  note: string;
  updatedAt: string;
}
export interface IdentityLink {
  customerId?: string;
  staffId?: string;
  displayName?: string;
}
export interface StoredResponse {
  endpoint: string;
  body: unknown;
}
export interface NewCaseWrite {
  record: CaseRecord;
  audit: AuditEntry[];
  idempotency?: { principal: string; endpoint: string; key: string; body: unknown; ttlSeconds: number };
}
export type CreateResult =
  { kind: 'created' } | { kind: 'idempotent-replay'; body: unknown } | { kind: 'open-case-exists'; caseId: string };

/** Data access used by the Lambda services. Implemented by DynamoRepository (AWS) and MemoryRepository (tests, local API). */
export interface Repository {
  /** What backs this repository; reported by /health so it never claims a store it didn't check. */
  readonly store: 'dynamodb' | 'in-memory';
  getShipment(id: string): Promise<ShipmentRecord | null>;
  listEvents(id: string): Promise<TrackingEvent[]>;
  getDepotFeed(depot: string): Promise<DepotFeed | undefined>;
  getCustomer(id: string): Promise<Customer | null>;
  listCasesForShipment(id: string): Promise<CaseRecord[]>;
  getCase(caseId: string): Promise<CaseRecord | null>;
  getOpenCaseId(shipmentId: string, type: CaseType): Promise<string | null>;
  getIdentityLink(sub: string): Promise<IdentityLink | null>;
  getIdempotent(principal: string, endpoint: string, key: string): Promise<StoredResponse | null>;
  getVerificationFailures(principal: string, shipmentId: string): Promise<number>;
  recordVerificationFailure(principal: string, shipmentId: string, ttlSeconds: number): Promise<number>;
  nextCaseNumber(): Promise<number>;
  createCase(write: NewCaseWrite): Promise<CreateResult>;
  ping(): Promise<void>;
}
