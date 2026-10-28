import { DynamoDBClient, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb';
import type { CaseRecord, CaseType, Customer, ShipmentRecord, TrackingEvent } from '@/lib/domain/types';
import { gsi, key } from './keys';
import type { CreateResult, DepotFeed, IdentityLink, NewCaseWrite, Repository, StoredResponse } from './repository';

const epoch = () => Math.floor(Date.now() / 1000);

/** Item shapes written to the core table. `data` holds the domain record; keys and index attributes sit beside it. */
export const caseItem = (c: CaseRecord) => {
  const { audit: _a, ...data } = c;
  return {
    ...key.caseMeta(c.caseId),
    entity: 'Case',
    version: 1,
    status: c.status,
    data,
    ...gsi.shipmentCases(c.shipmentId, c.openedAt, c.caseId),
    ...gsi.caseQueue(c.status !== 'RESOLVED', c.priority, c.updatedAt),
    ...(c.assigneeId ? gsi.assignee(c.assigneeId, c.status, c.updatedAt) : {}),
  };
};

export class DynamoRepository implements Repository {
  readonly store = 'dynamodb' as const;
  private readonly doc: DynamoDBDocumentClient;
  constructor(
    private readonly table: string,
    client?: DynamoDBClient,
  ) {
    this.doc = DynamoDBDocumentClient.from(client ?? new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
  }

  private async get<T>(k: { PK: string; SK: string }, consistent = false): Promise<T | null> {
    const r = await this.doc.send(new GetCommand({ TableName: this.table, Key: k, ConsistentRead: consistent }));
    return (r.Item as T | undefined) ?? null;
  }

  async getShipment(id: string) {
    return (await this.get<{ data: ShipmentRecord }>(key.shipment(id)))?.data ?? null;
  }
  async listEvents(id: string) {
    const r = await this.doc.send(
      new QueryCommand({
        TableName: this.table,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :evt)',
        ExpressionAttributeValues: { ':pk': `SHIP#${id}`, ':evt': 'EVT#' },
        ScanIndexForward: false,
        Limit: 200,
      }),
    );
    return (r.Items ?? []).map((i) => i.data as TrackingEvent);
  }
  async getDepotFeed(depot: string) {
    return (await this.get<{ data: DepotFeed }>(key.depotFeed(depot)))?.data;
  }
  async getCustomer(id: string) {
    return (await this.get<{ data: Customer }>(key.customer(id)))?.data ?? null;
  }
  async listCasesForShipment(id: string) {
    const r = await this.doc.send(
      new QueryCommand({
        TableName: this.table,
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :pk',
        ExpressionAttributeValues: { ':pk': `SHIP#${id}` },
        ScanIndexForward: false,
        Limit: 50,
      }),
    );
    return (r.Items ?? []).map((i) => i.data as CaseRecord);
  }
  async getCase(caseId: string) {
    return (await this.get<{ data: CaseRecord }>(key.caseMeta(caseId), true))?.data ?? null;
  }
  async getOpenCaseId(shipmentId: string, type: CaseType) {
    return (await this.get<{ caseId: string }>(key.openCaseLock(shipmentId, type), true))?.caseId ?? null;
  }
  async getIdentityLink(sub: string) {
    return (await this.get<{ data: IdentityLink }>(key.identity(sub)))?.data ?? null;
  }
  async getIdempotent(principal: string, endpoint: string, k: string) {
    const item = await this.get<{ endpoint: string; body: unknown; expiresAt: number }>(key.idempotency(principal, endpoint, k), true);
    return item && item.expiresAt > epoch() ? ({ endpoint: item.endpoint, body: item.body } satisfies StoredResponse) : null;
  }
  async getVerificationFailures(principal: string, shipmentId: string) {
    const item = await this.get<{ failures: number; expiresAt: number }>(key.verifyFailures(principal, shipmentId), true);
    return item && item.expiresAt > epoch() ? item.failures : 0;
  }
  async recordVerificationFailure(principal: string, shipmentId: string, ttlSeconds: number) {
    const r = await this.doc.send(
      new UpdateCommand({
        TableName: this.table,
        Key: key.verifyFailures(principal, shipmentId),
        UpdateExpression: 'ADD failures :one SET expiresAt = if_not_exists(expiresAt, :exp)',
        ExpressionAttributeValues: { ':one': 1, ':exp': epoch() + ttlSeconds },
        ReturnValues: 'UPDATED_NEW',
      }),
    );
    return Number(r.Attributes?.failures ?? 1);
  }
  async nextCaseNumber() {
    const r = await this.doc.send(
      new UpdateCommand({
        TableName: this.table,
        Key: key.caseCounter(),
        UpdateExpression: 'ADD #v :one',
        ExpressionAttributeNames: { '#v': 'value' },
        ExpressionAttributeValues: { ':one': 1 },
        ReturnValues: 'UPDATED_NEW',
      }),
    );
    return Number(r.Attributes?.value);
  }

  /** Case, audit entries, open-case lock and idempotency record succeed or fail together. */
  async createCase(w: NewCaseWrite): Promise<CreateResult> {
    const c = w.record;
    const items: NonNullable<TransactWriteCommandInput['TransactItems']> = [
      { Put: { TableName: this.table, Item: caseItem(c), ConditionExpression: 'attribute_not_exists(PK)' } },
      {
        Put: {
          TableName: this.table,
          Item: { ...key.openCaseLock(c.shipmentId, c.type), entity: 'OpenCaseLock', caseId: c.caseId },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
      ...w.audit.map((a, i) => ({ Put: { TableName: this.table, Item: { ...key.audit(c.caseId, a.at, i), entity: 'Audit', data: a } } })),
    ];
    if (w.idempotency) {
      const idem = w.idempotency;
      items.push({
        Put: {
          TableName: this.table,
          Item: {
            ...key.idempotency(idem.principal, idem.endpoint, idem.key),
            entity: 'Idempotency',
            endpoint: idem.endpoint,
            body: idem.body,
            expiresAt: epoch() + idem.ttlSeconds,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      });
    }
    try {
      await this.doc.send(new TransactWriteCommand({ TransactItems: items }));
      return { kind: 'created' };
    } catch (e) {
      if (!(e instanceof TransactionCanceledException)) throw e;
      const reasons = e.CancellationReasons ?? [];
      const failed = (i: number) => reasons[i]?.Code === 'ConditionalCheckFailed';
      if (w.idempotency && failed(items.length - 1)) {
        const stored = await this.getIdempotent(w.idempotency.principal, w.idempotency.endpoint, w.idempotency.key);
        if (stored) return { kind: 'idempotent-replay', body: stored.body };
      }
      if (failed(1)) {
        const existing = await this.getOpenCaseId(c.shipmentId, c.type);
        if (existing) return { kind: 'open-case-exists', caseId: existing };
      }
      throw e;
    }
  }

  /** Health check: a cheap GetItem proves the table is reachable with this role. */
  async ping() {
    await this.get(key.health());
  }
}
