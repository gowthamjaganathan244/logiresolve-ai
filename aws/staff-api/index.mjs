/**
 * logiresolve-dev-staff: read-only staff views over logiresolve-dev-core, plus an admin-only route
 * that creates synthetic test shipments. Deployed behind the existing API Gateway (18pvkex1t4) and
 * its Cognito authorizer (z6jhq5) by scripts/aws/deploy-staff-api.sh.
 *
 * Authorisation is enforced HERE from the verified token claims API Gateway passes in
 * requestContext.authorizer.claims, not by the frontend:
 *   GET  /staff/cases*, /staff/shipments* → logiresolve-support-agents, -operations-leads or -administrators
 *   GET  /staff/summary   → logiresolve-operations-leads or -administrators (operations summary)
 *   POST /staff/shipments → logiresolve-administrators only
 * The customer-facing Lambdas and their ownership checks are untouched.
 *
 * Routes (REST API, Lambda proxy integration):
 *   GET  /staff/summary
 *   GET  /staff/cases[?status=OPEN]
 *   GET  /staff/cases/{caseId}
 *   GET  /staff/shipments
 *   GET  /staff/shipments/{shipmentId}
 *   POST /staff/shipments   { shipmentId, customerId?, origin?, destination?, serviceLevel?, status?, lastScanAt?, templateId? }
 *
 * The table layout is read defensively (shipments: PK=SHIP#<id>, SK=META; events: SK=EVENT#…/EVT#…
 * under the shipment; cases: items whose caseId starts with LR-; audit: SK/PK starting AUDIT).
 * A Scan is fine for this small dev table; switch to GSIs before real volumes.
 */
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, QueryCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';

const TABLE = process.env.TABLE_NAME ?? 'logiresolve-dev-core';
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
const STAFF = ['logiresolve-support-agents', 'logiresolve-operations-leads', 'logiresolve-administrators'];
const ADMIN = ['logiresolve-administrators'];
const SUMMARY = ['logiresolve-operations-leads', 'logiresolve-administrators'];
const PROTECTED = ['AU938472', 'AU938473'];
const MAX_ITEMS = 5000;

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body: JSON.stringify(body),
});
const log = (o) => console.log(JSON.stringify({ level: 'info', service: 'logiresolve-dev-staff', ...o }));

/** cognito:groups arrives as an array, "a,b", "a b" or "[a b]" depending on the authorizer. */
export function groupsOf(event) {
  const raw = event?.requestContext?.authorizer?.claims?.['cognito:groups'];
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw !== 'string') return [];
  return raw
    .replace(/^\[|\]$/g, '')
    .split(/[,\s]+/)
    .filter(Boolean);
}

const isShipment = (i) => typeof i.PK === 'string' && i.PK.startsWith('SHIP#') && i.SK === 'META';
const isEvent = (i) => typeof i.PK === 'string' && i.PK.startsWith('SHIP#') && typeof i.SK === 'string' && /^(EVENT|EVT)#/i.test(i.SK);
const isAudit = (i) => (typeof i.SK === 'string' && /^AUDIT/i.test(i.SK)) || (typeof i.PK === 'string' && i.PK.startsWith('AUDIT#'));
const isCase = (i) => typeof i.caseId === 'string' && i.caseId.startsWith('LR-') && !isAudit(i) && !isEvent(i) && i.status !== undefined;
const clean = (i) => Object.fromEntries(Object.entries(i).filter(([k]) => !/^(PK|SK|GSI\d*(PK|SK))$/.test(k)));
const shipmentIdOf = (i) => i.shipmentId ?? (typeof i.PK === 'string' ? i.PK.replace(/^SHIP#/, '') : undefined);

export function classify(items) {
  const shipments = [];
  const events = [];
  const audits = [];
  const cases = new Map();
  for (const i of items) {
    if (isShipment(i)) shipments.push(i);
    else if (isEvent(i)) events.push(i);
    else if (isAudit(i)) audits.push(i);
    if (isCase(i)) {
      const prev = cases.get(i.caseId);
      // Prefer the case's own record (SK=META or CASE…) when the case appears under several keys.
      if (!prev || /^(META|CASE)/.test(String(i.SK ?? '')) || String(i.updatedAt ?? '') > String(prev.updatedAt ?? ''))
        cases.set(i.caseId, i);
    }
  }
  return { shipments, events, audits, cases: [...cases.values()] };
}

async function scanAll() {
  const out = [];
  let ExclusiveStartKey;
  do {
    const r = await db.send(new ScanCommand({ TableName: TABLE, ExclusiveStartKey }));
    out.push(...(r.Items ?? []));
    ExclusiveStartKey = r.LastEvaluatedKey;
  } while (ExclusiveStartKey && out.length < MAX_ITEMS);
  return out;
}
const partition = async (pk) =>
  (await db.send(new QueryCommand({ TableName: TABLE, KeyConditionExpression: 'PK = :pk', ExpressionAttributeValues: { ':pk': pk } })))
    .Items ?? [];
const byTimeDesc = (a, b) =>
  String(b.updatedAt ?? b.createdAt ?? b.timestamp ?? b.SK ?? '').localeCompare(
    String(a.updatedAt ?? a.createdAt ?? a.timestamp ?? a.SK ?? ''),
  );
const openStatus = (s) => !['RESOLVED', 'CLOSED', 'CANCELLED', 'COMPLETED'].includes(String(s ?? '').toUpperCase());
const countBy = (xs, f) => xs.reduce((m, x) => ((m[f(x)] = (m[f(x)] ?? 0) + 1), m), {});

async function createShipment(body, claims) {
  const id = String(body.shipmentId ?? '').toUpperCase();
  if (!/^AU\d{6}$/.test(id)) return json(400, { message: 'shipmentId must be AU followed by 6 digits.' });
  if (PROTECTED.includes(id)) return json(400, { message: `${id} is a documented demo record and can't be replaced.` });
  if ((await partition(`SHIP#${id}`)).length) return json(409, { message: `Shipment ${id} already exists.` });
  const templateId = String(body.templateId ?? 'AU938472').toUpperCase();
  const template = await partition(`SHIP#${templateId}`);
  if (!template.length) return json(400, { message: `Template shipment ${templateId} not found.` });
  const swap = (v) =>
    typeof v === 'string'
      ? v.split(templateId).join(id)
      : Array.isArray(v)
        ? v.map(swap)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]))
          : v;
  const overrides = Object.fromEntries(
    ['customerId', 'origin', 'destination', 'serviceLevel', 'status', 'lastScanAt', 'lastLocation', 'expectedDelivery']
      .filter((k) => typeof body[k] === 'string' && body[k].trim())
      .map((k) => [k, body[k].trim().slice(0, 120)]),
  );
  const now = new Date().toISOString();
  const created = [];
  for (const t of template) {
    const item = { ...swap(t), isTestFixture: true, createdBy: claims.sub, createdAt: t.SK === 'META' ? now : t.createdAt };
    if (t.SK === 'META') {
      Object.assign(item, overrides);
      // Keep customer-linked index keys consistent when the owner changes.
      if (overrides.customerId && t.customerId)
        for (const [k, v] of Object.entries(item))
          if (typeof v === 'string' && /^GSI\d*(PK|SK)$/.test(k)) item[k] = v.split(t.customerId).join(overrides.customerId);
    }
    await db.send(new PutCommand({ TableName: TABLE, Item: item, ConditionExpression: 'attribute_not_exists(PK)' }));
    created.push(item.SK);
  }
  log({ route: 'POST /staff/shipments', shipmentId: id, items: created.length });
  return json(201, { shipmentId: id, created, templateId });
}

export async function handler(event) {
  const t0 = Date.now();
  const route = `${event.httpMethod} ${event.resource}`;
  const groups = groupsOf(event);
  const claims = event?.requestContext?.authorizer?.claims ?? {};
  const isAdmin = groups.some((g) => ADMIN.includes(g));
  if (!groups.some((g) => STAFF.includes(g))) {
    log({ route, status: 403, reason: 'not-staff' });
    return json(403, { message: 'Staff access only (support agents, operations leads, administrators).' });
  }
  try {
    if (route === 'POST /staff/shipments') {
      if (!isAdmin) return json(403, { message: 'Only administrators can create test shipments.' });
      let body = {};
      try {
        body = JSON.parse(event.body || '{}');
      } catch {
        return json(400, { message: 'Body must be JSON.' });
      }
      return await createShipment(body, claims);
    }
    const p = event.pathParameters ?? {};
    if (route === 'GET /staff/shipments/{shipmentId}') {
      const id = String(p.shipmentId ?? '').toUpperCase();
      const items = await partition(`SHIP#${id}`);
      const meta = items.find(isShipment);
      if (!meta) return json(404, { message: 'Shipment not found' });
      const all = classify(await scanAll());
      return json(200, {
        shipment: clean(meta),
        events: items.filter(isEvent).map(clean).sort(byTimeDesc),
        cases: all.cases
          .filter((c) => c.shipmentId === id)
          .map(clean)
          .sort(byTimeDesc),
      });
    }
    if (route === 'GET /staff/summary' && !groups.some((g) => SUMMARY.includes(g))) {
      log({ route, status: 403, reason: 'not-lead-or-admin' });
      return json(403, { message: 'The operations summary is limited to operations leads and administrators.' });
    }
    const all = classify(await scanAll());
    let res;
    switch (route) {
      case 'GET /staff/summary':
        res = json(200, {
          shipments: all.shipments.length,
          shipmentsByStatus: countBy(all.shipments, (s) => s.status ?? 'UNKNOWN'),
          cases: all.cases.length,
          openCases: all.cases.filter((c) => openStatus(c.status)).length,
          casesByStatus: countBy(all.cases, (c) => c.status ?? 'UNKNOWN'),
          generatedAt: new Date().toISOString(),
        });
        break;
      case 'GET /staff/cases': {
        const status = event.queryStringParameters?.status?.toUpperCase();
        const cases = all.cases.filter((c) => !status || String(c.status).toUpperCase() === status);
        res = json(200, { cases: cases.map(clean).sort(byTimeDesc) });
        break;
      }
      case 'GET /staff/cases/{caseId}': {
        const c = all.cases.find((x) => x.caseId === p.caseId);
        if (!c) return json(404, { message: 'Case not found' });
        const sid = c.shipmentId;
        res = json(200, {
          case: clean(c),
          audit: all.audits
            .filter((a) => a.caseId === c.caseId || String(a.PK ?? '').includes(c.caseId))
            .map(clean)
            .sort(byTimeDesc),
          shipment: all.shipments.find((s) => shipmentIdOf(s) === sid) ? clean(all.shipments.find((s) => shipmentIdOf(s) === sid)) : null,
          events: all.events
            .filter((e) => e.PK === `SHIP#${sid}`)
            .map(clean)
            .sort(byTimeDesc),
        });
        break;
      }
      case 'GET /staff/shipments': {
        const open = new Map(all.cases.filter((c) => openStatus(c.status)).map((c) => [c.shipmentId, c.caseId]));
        res = json(200, { shipments: all.shipments.map((s) => ({ ...clean(s), openCaseId: open.get(shipmentIdOf(s)) ?? null })) });
        break;
      }
      default:
        return json(404, { message: 'Not found' });
    }
    log({ route, status: res.statusCode, ms: Date.now() - t0, items: all.shipments.length + all.cases.length });
    return res;
  } catch (e) {
    console.error(JSON.stringify({ level: 'error', service: 'logiresolve-dev-staff', route, error: e?.name ?? 'Error' }));
    return json(500, { message: 'Staff API error.' });
  }
}
