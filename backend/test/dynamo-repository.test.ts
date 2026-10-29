/**
 * DynamoRepository command shapes (no AWS calls; aws-sdk-client-mock intercepts the client).
 * These pin the conditional writes and keys that guarantee idempotency and one open case per type.
 */
import { DynamoDBClient, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoRepository } from '../core/dynamo-repository';
import { buildSeed } from '../scripts/fixtures';
import { seedItems, seedTable } from '../scripts/seed';
import type { CaseRecord } from '@/lib/domain/types';
import { DEMO_NOW } from '@/lib/utilities/time';

const ddb = mockClient(DynamoDBDocumentClient);
const repo = new DynamoRepository('logiresolve-dev-core', new DynamoDBClient({ region: 'ap-southeast-2' }));
beforeEach(() => ddb.reset());

const sampleCase = (): CaseRecord => ({
  ...buildSeed().cases.find((c) => c.caseId === 'C-83911')!,
  caseId: 'C-83921',
  audit: [],
});

describe('DynamoRepository', () => {
  it('creates a case, audit, open-case lock and idempotency record in one transaction', async () => {
    ddb.on(TransactWriteCommand).resolves({});
    const c = sampleCase();
    const r = await repo.createCase({
      record: c,
      audit: [{ at: c.openedAt, actor: 'x', kind: 'ai', text: 'opened' }],
      idempotency: {
        principal: 'sub-1',
        endpoint: 'createInvestigation',
        key: 'k-12345678',
        body: { caseId: c.caseId },
        ttlSeconds: 86400,
      },
    });
    expect(r).toEqual({ kind: 'created' });
    const items = ddb.commandCalls(TransactWriteCommand)[0]!.args[0].input.TransactItems!;
    expect(items).toHaveLength(4);
    expect(items[0]!.Put).toMatchObject({
      Item: { PK: 'CASE#C-83921', SK: 'META', GSI1PK: `SHIP#${c.shipmentId}`, GSI3PK: 'CASES#ACTIVE', version: 1 },
      ConditionExpression: 'attribute_not_exists(PK)',
    });
    expect(items[0]!.Put!.Item).not.toHaveProperty('data.audit');
    expect(items[1]!.Put).toMatchObject({
      Item: { PK: `OPENCASE#${c.shipmentId}#${c.type}`, caseId: 'C-83921' },
      ConditionExpression: 'attribute_not_exists(PK)',
    });
    expect(items[2]!.Put!.Item!.SK).toMatch(/^AUDIT#/);
    expect(items[3]!.Put).toMatchObject({
      Item: { PK: 'IDEM#sub-1#createInvestigation#k-12345678', expiresAt: expect.any(Number) },
      ConditionExpression: 'attribute_not_exists(PK)',
    });
  });
  it('turns a failed idempotency condition into a replay of the stored response', async () => {
    ddb.on(TransactWriteCommand).rejects(
      new TransactionCanceledException({
        message: 'cancelled',
        $metadata: {},
        CancellationReasons: [{ Code: 'None' }, { Code: 'None' }, { Code: 'ConditionalCheckFailed' }],
      }), // case, lock, idempotency (no audit items)
    );
    ddb.on(GetCommand).resolves({
      Item: {
        endpoint: 'createInvestigation',
        body: { caseId: 'C-83921', existing: false },
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      },
    });
    const c = sampleCase();
    const r = await repo.createCase({
      record: c,
      audit: [],
      idempotency: { principal: 'p', endpoint: 'createInvestigation', key: 'k-12345678', body: {}, ttlSeconds: 60 },
    });
    expect(r).toEqual({ kind: 'idempotent-replay', body: { caseId: 'C-83921', existing: false } });
  });
  it('turns a failed lock condition into the existing open case', async () => {
    ddb.on(TransactWriteCommand).rejects(
      new TransactionCanceledException({
        message: 'cancelled',
        $metadata: {},
        CancellationReasons: [{ Code: 'None' }, { Code: 'ConditionalCheckFailed' }],
      }),
    );
    ddb.on(GetCommand).resolves({ Item: { caseId: 'C-83911' } });
    expect(await repo.createCase({ record: sampleCase(), audit: [] })).toEqual({ kind: 'open-case-exists', caseId: 'C-83911' });
  });
  it('allocates case numbers with an atomic counter', async () => {
    ddb.on(UpdateCommand).resolves({ Attributes: { value: 83921 } });
    expect(await repo.nextCaseNumber()).toBe(83921);
    expect(ddb.commandCalls(UpdateCommand)[0]!.args[0].input).toMatchObject({
      Key: { PK: 'COUNTER#CASE', SK: 'META' },
      UpdateExpression: 'ADD #v :one',
    });
  });
  it('reads events newest first and cases through GSI1', async () => {
    ddb.on(QueryCommand).resolves({ Items: [] });
    await repo.listEvents('AU938472');
    await repo.listCasesForShipment('AU938472');
    const [ev, cs] = ddb.commandCalls(QueryCommand).map((c) => c.args[0].input);
    expect(ev).toMatchObject({ KeyConditionExpression: 'PK = :pk AND begins_with(SK, :evt)', ScanIndexForward: false });
    expect(cs).toMatchObject({ IndexName: 'GSI1', ExpressionAttributeValues: { ':pk': 'SHIP#AU938472' } });
  });
  it('ignores expired idempotency records', async () => {
    ddb.on(GetCommand).resolves({ Item: { endpoint: 'x', body: {}, expiresAt: 1 } });
    expect(await repo.getIdempotent('p', 'x', 'k')).toBeNull();
  });
});

describe('seed data', () => {
  it('shifts the demo timeline so the seed moment equals the demo clock', () => {
    const now = Date.parse('2026-11-02T09:00:00+11:00');
    const seed = buildSeed(now);
    const s = seed.shipments.find((x) => x.shipmentId === 'AU938472')!;
    expect((now - Date.parse(s.lastScanAt)) / 36e5).toBeCloseTo((Date.parse(DEMO_NOW) - Date.parse('2026-10-17T07:41:00+11:00')) / 36e5, 5);
    expect(s.expectedDelivery).toBe('2026-11-02');
  });
  it('writes every fixture with the agreed keys', () => {
    const items = seedItems(buildSeed());
    const count = (prefix: string, sk?: string) =>
      items.filter((i) => String(i.PK).startsWith(prefix) && (!sk || String(i.SK).startsWith(sk))).length;
    expect(count('SHIP#', 'META')).toBe(26);
    expect(count('CASE#', 'META')).toBe(16);
    expect(count('CUST#')).toBe(25);
    expect(count('OPENCASE#')).toBe(12);
    expect(items.find((i) => i.PK === 'COUNTER#CASE')).toMatchObject({ value: 83920 });
    // Returned and delivered shipments are not in the active-by-depot index.
    expect(items.find((i) => i.PK === 'SHIP#AU938966')).not.toHaveProperty('GSI2PK');
    expect(items.find((i) => i.PK === 'SHIP#AU938472')).toMatchObject({
      GSI2PK: 'DEPOT#Sydney Distribution Centre#ACTIVE',
      GSI5PK: 'CUST#CUST-104',
    });
  });
  it('refuses to seed anything but a dev table', async () => {
    await expect(seedTable('logiresolve-dev-core')).rejects.toThrow(/deployed LogiResolve backend uses a table with this name/);
    await expect(seedTable('logiresolve-prod-core')).rejects.toThrow(/only \*-dev-core/);
  });
});
