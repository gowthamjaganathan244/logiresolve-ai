/**
 * Seeds (and optionally resets) the DEV core table from the demonstration fixtures.
 *   npm run seed            → write fixtures (overwrites same keys)
 *   npm run seed -- --reset → delete every item first, then write fixtures (dev tables only)
 * Uses your own AWS credentials (e.g. `aws sso login --profile logiresolve-dev`), never the Lambdas'.
 */
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { BatchWriteCommand, DynamoDBDocumentClient, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { isTerminal } from '@/lib/domain/shipments';
import { caseItem } from '../core/dynamo-repository';
import { gsi, key } from '../core/keys';
import { buildSeed, type SeedData } from './fixtures';
import { loadOutputs } from './outputs';

export function seedItems(seed: SeedData): Record<string, unknown>[] {
  const items: Record<string, unknown>[] = [
    { ...key.health(), entity: 'Health' },
    { ...key.caseCounter(), entity: 'Counter', value: seed.counterStart },
  ];
  for (const s of seed.shipments)
    items.push({
      ...key.shipment(s.shipmentId),
      entity: 'Shipment',
      data: s,
      ...gsi.customerShipments(s.customerId, s.shipmentId),
      ...(isTerminal(s) ? {} : gsi.activeByDepot(s.depot, s.lastScanAt)),
    });
  for (const [id, evs] of Object.entries(seed.events))
    evs.forEach((e, i) => items.push({ ...key.event(id, e.at, i), entity: 'TrackingEvent', data: e }));
  for (const [depot, feed] of Object.entries(seed.feeds)) items.push({ ...key.depotFeed(depot), entity: 'DepotFeed', data: feed });
  for (const [id, c] of Object.entries(seed.customers)) items.push({ ...key.customer(id), entity: 'Customer', data: c });
  for (const c of seed.cases) {
    items.push(caseItem(c));
    c.audit.forEach((a, i) => items.push({ ...key.audit(c.caseId, a.at, i), entity: 'Audit', data: a }));
    if (c.status !== 'RESOLVED') items.push({ ...key.openCaseLock(c.shipmentId, c.type), entity: 'OpenCaseLock', caseId: c.caseId });
  }
  return items;
}

async function batch(doc: DynamoDBDocumentClient, table: string, requests: Record<string, unknown>[]) {
  for (let i = 0; i < requests.length; i += 25) {
    let pending: Record<string, unknown>[] | undefined = requests.slice(i, i + 25);
    for (let attempt = 0; pending?.length && attempt < 8; attempt++) {
      const r = await doc.send(new BatchWriteCommand({ RequestItems: { [table]: pending as never } }));
      pending = r.UnprocessedItems?.[table] as Record<string, unknown>[] | undefined;
      if (pending?.length) await new Promise((res) => setTimeout(res, 100 * 2 ** attempt));
    }
    if (pending?.length) throw new Error(`Seed failed: ${pending.length} items unprocessed`);
  }
}

export async function seedTable(table: string, opts: { reset?: boolean; client?: DynamoDBClient } = {}) {
  if (!/-dev-core$/.test(table)) throw new Error(`Refusing to seed ${table}: only *-dev-core tables can be seeded.`);
  // The deployed backend's table has the same name and holds its own synthetic records. Seeding (and
  // especially --reset, which deletes every item) is only for a table this CDK slice created.
  if (process.env.LOGIRESOLVE_ALLOW_CDK_SLICE !== 'yes')
    throw new Error(
      `Refusing to seed ${table}: the deployed LogiResolve backend uses a table with this name. ` +
        'Set LOGIRESOLVE_ALLOW_CDK_SLICE=yes only in a separate account that runs this CDK slice.',
    );
  const doc = DynamoDBDocumentClient.from(opts.client ?? new DynamoDBClient({ region: 'ap-southeast-2' }), {
    marshallOptions: { removeUndefinedValues: true },
  });
  let deleted = 0;
  if (opts.reset) {
    let start: Record<string, unknown> | undefined;
    do {
      const page = await doc.send(new ScanCommand({ TableName: table, ProjectionExpression: 'PK, SK', ExclusiveStartKey: start }));
      const keys = (page.Items ?? []).map((k) => ({ DeleteRequest: { Key: { PK: k.PK, SK: k.SK } } }));
      await batch(doc, table, keys);
      deleted += keys.length;
      start = page.LastEvaluatedKey;
    } while (start);
  }
  const seed = buildSeed();
  const items = seedItems(seed);
  await batch(
    doc,
    table,
    items.map((Item) => ({ PutRequest: { Item } })),
  );
  return { table, deleted, written: items.length, shiftedByHours: Math.round(seed.shiftedBy / 36e5) };
}

if (process.argv[1] && /seed\.ts$/.test(process.argv[1])) {
  const table = process.env.TABLE_NAME ?? loadOutputs().TableName;
  seedTable(table, { reset: process.argv.includes('--reset') })
    .then((r) => console.log(JSON.stringify(r)))
    .catch((e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    });
}
