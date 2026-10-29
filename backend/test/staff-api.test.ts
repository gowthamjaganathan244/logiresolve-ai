/**
 * The staff Lambda (../aws/staff-api/index.mjs) against an in-memory DynamoDB mock shaped like the
 * deployed table. Proves the authorisation rules and the shaping; not a test of the real table.
 */
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, PutCommand, QueryCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error -- plain ESM Lambda without type declarations
import { classify, groupsOf, handler } from '../../aws/staff-api/index.mjs';

const ddb = mockClient(DynamoDBDocumentClient);
let table: Record<string, unknown>[];
const seed = () => [
  { PK: 'SHIP#AU938472', SK: 'META', shipmentId: 'AU938472', customerId: 'CUST-104', status: 'IN_TRANSIT', GSI1PK: 'CUST#CUST-104' },
  { PK: 'SHIP#AU938472', SK: 'EVENT#2026-10-26T06:00:00+11:00', description: 'Arrived', timestamp: '2026-10-26T06:00:00+11:00' },
  { PK: 'SHIP#AU938473', SK: 'META', shipmentId: 'AU938473', customerId: 'CUST-104', status: 'DELIVERY_EXCEPTION' },
  { PK: 'SHIP#AU938999', SK: 'META', shipmentId: 'AU938999', customerId: 'CUST-200', status: 'DELIVERED' },
  {
    PK: 'CASE#LR-a45e90e6c95e',
    SK: 'META',
    caseId: 'LR-a45e90e6c95e',
    shipmentId: 'AU938472',
    status: 'ESCALATION_REQUESTED',
    updatedAt: '2026-10-27T10:00:00Z',
  },
  { PK: 'CASE#LR-a45e90e6c95e', SK: 'AUDIT#2026-10-27T10:00:00Z', caseId: 'LR-a45e90e6c95e', action: 'ESCALATION_REQUESTED' },
  { PK: 'CASE#LR-a6761f972d71', SK: 'META', caseId: 'LR-a6761f972d71', shipmentId: 'AU938473', status: 'REDELIVERY_REQUESTED' },
];
const ev = (method: string, resource: string, groups: string, extra: Record<string, unknown> = {}) => ({
  httpMethod: method,
  resource,
  requestContext: { authorizer: { claims: { sub: 'sub-1', 'cognito:groups': groups } } },
  ...extra,
});
const body = (r: { body: string }) => JSON.parse(r.body);

beforeEach(() => {
  table = seed();
  ddb.reset();
  ddb.on(ScanCommand).callsFake(() => ({ Items: table }));
  ddb.on(QueryCommand).callsFake((i: { ExpressionAttributeValues: { ':pk': string } }) => ({
    Items: table.filter((x) => x.PK === i.ExpressionAttributeValues[':pk']),
  }));
  ddb.on(PutCommand).callsFake((i: { Item: Record<string, unknown> }) => {
    if (table.some((x) => x.PK === i.Item.PK && x.SK === i.Item.SK))
      throw Object.assign(new Error('exists'), { name: 'ConditionalCheckFailedException' });
    table.push(i.Item);
    return {};
  });
});

describe('staff Lambda', () => {
  it('parses cognito:groups in every format API Gateway uses', () => {
    expect(groupsOf(ev('GET', '/x', 'a,b'))).toEqual(['a', 'b']);
    expect(groupsOf(ev('GET', '/x', '[a b]'))).toEqual(['a', 'b']);
    expect(groupsOf({ requestContext: { authorizer: { claims: { 'cognito:groups': ['a'] } } } })).toEqual(['a']);
    expect(groupsOf({})).toEqual([]);
  });

  it('refuses customers and users without a staff group', async () => {
    expect((await handler(ev('GET', '/staff/cases', 'logiresolve-customers'))).statusCode).toBe(403);
    expect((await handler(ev('GET', '/staff/cases', ''))).statusCode).toBe(403);
  });

  it('lists every case and shipment for staff, without table keys', async () => {
    const cases = body(await handler(ev('GET', '/staff/cases', 'logiresolve-support-agents')));
    expect(cases.cases.map((c: { caseId: string }) => c.caseId).sort()).toEqual(['LR-a45e90e6c95e', 'LR-a6761f972d71']);
    expect(cases.cases[0].PK).toBeUndefined();
    const ships = body(await handler(ev('GET', '/staff/shipments', 'logiresolve-operations-leads')));
    expect(ships.shipments).toHaveLength(3);
    expect(ships.shipments.find((s: { shipmentId: string }) => s.shipmentId === 'AU938472').openCaseId).toBe('LR-a45e90e6c95e');
    const filtered = body(
      await handler(ev('GET', '/staff/cases', 'logiresolve-administrators', { queryStringParameters: { status: 'redelivery_requested' } })),
    );
    expect(filtered.cases).toHaveLength(1);
  });

  it('returns a case with its audit, shipment and events, and a shipment with its cases', async () => {
    const c = body(
      await handler(ev('GET', '/staff/cases/{caseId}', 'logiresolve-support-agents', { pathParameters: { caseId: 'LR-a45e90e6c95e' } })),
    );
    expect(c.case.status).toBe('ESCALATION_REQUESTED');
    expect(c.audit).toHaveLength(1);
    expect(c.shipment.shipmentId).toBe('AU938472');
    expect(c.events).toHaveLength(1);
    const s = body(
      await handler(
        ev('GET', '/staff/shipments/{shipmentId}', 'logiresolve-support-agents', { pathParameters: { shipmentId: 'au938472' } }),
      ),
    );
    expect(s.cases[0].caseId).toBe('LR-a45e90e6c95e');
    expect(
      (await handler(ev('GET', '/staff/cases/{caseId}', 'logiresolve-support-agents', { pathParameters: { caseId: 'LR-nope' } })))
        .statusCode,
    ).toBe(404);
  });

  it('summarises counts for operations leads and administrators only', async () => {
    const denied = await handler(ev('GET', '/staff/summary', 'logiresolve-support-agents'));
    expect(denied.statusCode).toBe(403);
    expect(ddb.commandCalls(ScanCommand)).toHaveLength(0);
    for (const g of [
      'logiresolve-operations-leads',
      'logiresolve-administrators',
      'logiresolve-support-agents,logiresolve-operations-leads',
    ]) {
      const s = body(await handler(ev('GET', '/staff/summary', g)));
      expect(s).toMatchObject({ shipments: 3, cases: 2, openCases: 2, shipmentsByStatus: { IN_TRANSIT: 1 } });
    }
  });

  it('lets only administrators create test shipments, cloned from the template, never overwriting', async () => {
    const make = (groups: string, b: unknown) => handler(ev('POST', '/staff/shipments', groups, { body: JSON.stringify(b) }));
    expect((await make('logiresolve-support-agents', { shipmentId: 'AU900010' })).statusCode).toBe(403);
    expect((await make('logiresolve-administrators', { shipmentId: 'AU938473' })).statusCode).toBe(400);
    expect((await make('logiresolve-administrators', { shipmentId: 'bad' })).statusCode).toBe(400);
    const r = await make('logiresolve-administrators', { shipmentId: 'AU900010', origin: 'Perth WA', status: 'DELIVERY_EXCEPTION' });
    expect(r.statusCode).toBe(201);
    const meta = table.find((x) => x.PK === 'SHIP#AU900010' && x.SK === 'META')!;
    expect(meta).toMatchObject({
      shipmentId: 'AU900010',
      origin: 'Perth WA',
      status: 'DELIVERY_EXCEPTION',
      customerId: 'CUST-104',
      isTestFixture: true,
      GSI1PK: 'CUST#CUST-104',
    });
    expect(table.filter((x) => x.PK === 'SHIP#AU900010')).toHaveLength(2);
    expect(table.find((x) => x.PK === 'SHIP#AU938472' && x.SK === 'META')!.shipmentId).toBe('AU938472');
    expect((await make('logiresolve-administrators', { shipmentId: 'AU900010' })).statusCode).toBe(409);
    const moved = await make('logiresolve-administrators', { shipmentId: 'AU900011', customerId: 'CUST-200' });
    expect(moved.statusCode).toBe(201);
    expect(table.find((x) => x.PK === 'SHIP#AU900011' && x.SK === 'META')).toMatchObject({
      customerId: 'CUST-200',
      GSI1PK: 'CUST#CUST-200',
    });
  });

  it('classifies audit records separately from cases', () => {
    const c = classify(seed());
    expect(c.cases).toHaveLength(2);
    expect(c.audits).toHaveLength(1);
    expect(c.events).toHaveLength(1);
  });
});
