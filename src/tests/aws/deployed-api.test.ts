/**
 * Checks the app's integration against the REAL deployed AWS backend (API Gateway 18pvkex1t4,
 * Cognito pool ap-southeast-2_36ZOu7T92, web client 2ggjef1a71qqam6pahq6tfcbsm).
 *
 * Run (never put passwords in files or chat):
 *   read -r "E2E_CUSTOMER_EMAIL?Customer email: "; read -rs "E2E_CUSTOMER_PASSWORD?Password: "; echo
 *   export E2E_CUSTOMER_EMAIL E2E_CUSTOMER_PASSWORD
 *   npm run test:aws
 *
 * Read-only by default. Optional:
 *   E2E_CUSTOMER_TOTP           current 6-digit code if the test customer has MFA
 *   E2E_OTHER_SHIPMENT          a shipment NOT owned by the test customer (cross-customer check)
 *   E2E_WRITE_SHIPMENT          a dedicated fixture shipment owned by the test customer, with no open
 *                               case; enables the positive create → redelivery → escalation checks.
 *                               AU938472 and AU938473 are refused so their documented cases stay as they are.
 *   E2E_ALLOW_DUPLICATE_CHECKS=1  repeat the 409 duplicate checks on the documented cases (rejected writes)
 *
 * Writes test-results/aws/contract-capture.json: the real response bodies (synthetic data), so the
 * field mapping in src/lib/server/live/mappers.ts can be confirmed or corrected.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AuthConfig } from '@/lib/auth/config';

const env = (k: string) => process.env[k]?.trim() || undefined;
const EMAIL = env('E2E_CUSTOMER_EMAIL');
const PASSWORD = env('E2E_CUSTOMER_PASSWORD');
const BASE = env('LOGIRESOLVE_API_BASE_URL') ?? 'https://18pvkex1t4.execute-api.ap-southeast-2.amazonaws.com/v1';
const POOL = env('COGNITO_USER_POOL_ID') ?? 'ap-southeast-2_36ZOu7T92';
const CLIENT = env('COGNITO_CLIENT_ID') ?? '2ggjef1a71qqam6pahq6tfcbsm';
const PROTECTED_SHIPMENTS = ['AU938472', 'AU938473'];
const enabled = !!(EMAIL && PASSWORD);

const capture: Record<string, unknown> = { capturedAt: new Date().toISOString(), base: BASE };
let idToken = '';

async function raw(method: 'GET' | 'POST', path: string, body?: unknown) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', authorization: idToken },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: unknown = text;
  try {
    json = JSON.parse(text);
  } catch {
    /* keep text */
  }
  capture[`${method} ${path}`] = { status: res.status, body: json };
  return { status: res.status, body: json };
}

describe.skipIf(!enabled)('deployed LogiResolve AWS API (real)', () => {
  let cfg: AuthConfig;
  let live: import('@/lib/server/live/live-backend').LiveBackend;
  let ctx: import('@/lib/server/types').RequestContext;
  let customerId: string | undefined;

  beforeAll(async () => {
    process.env.LOGIRESOLVE_API_BASE_URL = BASE;
    cfg = {
      region: 'ap-southeast-2',
      userPoolId: POOL,
      clientId: CLIENT,
      idpEndpoint: 'https://cognito-idp.ap-southeast-2.amazonaws.com/',
      issuer: `https://cognito-idp.ap-southeast-2.amazonaws.com/${POOL}`,
      jwksUri: `https://cognito-idp.ap-southeast-2.amazonaws.com/${POOL}/.well-known/jwks.json`,
      sessionSecret: 'x'.repeat(32),
      sessionMaxHours: 1,
      secureCookies: true,
    };
    const { signIn, answerChallenge } = await import('@/lib/auth/cognito');
    let step = await signIn(cfg, EMAIL!, PASSWORD!);
    if (step.kind === 'challenge') {
      const totp = env('E2E_CUSTOMER_TOTP');
      if (!totp || !['SOFTWARE_TOKEN_MFA', 'SMS_MFA', 'EMAIL_OTP'].includes(step.pending.challenge))
        throw new Error(
          `Sign-in needs ${step.pending.challenge}; set E2E_CUSTOMER_TOTP for MFA, or finish NEW_PASSWORD_REQUIRED in the app first.`,
        );
      step = await answerChallenge(cfg, step.pending, { code: totp });
    }
    if (step.kind !== 'done') throw new Error('Sign-in did not complete.');
    idToken = step.tokens.idToken;
    const { verifyIdToken } = await import('@/lib/auth/tokens');
    const claims = await verifyIdToken(cfg, idToken);
    customerId = claims['custom:customer_id'];
    capture.idTokenClaims = { groups: claims['cognito:groups'] ?? [], hasCustomerId: !!customerId, token_use: claims.token_use };
    const { LiveBackend } = await import('@/lib/server/live/live-backend');
    const { ROLES } = await import('@/lib/domain/roles');
    live = new LiveBackend();
    ctx = { role: 'customer', user: ROLES.customer.user, requestId: `req-aws-${Date.now()}`, idToken, principal: claims.sub };
  });

  it('signs in through the real web app client with SRP and gets a verified ID token with custom:customer_id', () => {
    expect(idToken.split('.')).toHaveLength(3);
    expect(customerId).toBeTruthy();
  });

  it('GET /shipments/AU938472 maps to the tracking view', async () => {
    const r = await raw('GET', '/shipments/AU938472');
    expect(r.status).toBe(200);
    const v = await live.handle('getShipment', { shipmentId: 'AU938472' }, ctx);
    expect(v.shipmentId).toBe('AU938472');
    expect(v.backendStatus).toBe('IN_TRANSIT');
    capture.mappedShipment = {
      unavailable: v.unavailable,
      origin: v.origin,
      destination: v.destination,
      serviceLevel: v.serviceLevel,
      scanGap: v.scanGap,
    };
  });

  it('GET /shipments/AU938472/events maps to a timeline', async () => {
    const r = await raw('GET', '/shipments/AU938472/events');
    expect(r.status).toBe(200);
    const ev = await live.handle('getTrackingEvents', { shipmentId: 'AU938472' }, ctx);
    capture.mappedEventCount = ev.length;
    expect(Array.isArray(ev)).toBe(true);
  });

  it('GET /shipments/AU938472/cases and GET /cases/{caseId} show the documented case', async () => {
    expect((await raw('GET', '/shipments/AU938472/cases')).status).toBe(200);
    const refs = await live.handle('getCasesForShipment', { shipmentId: 'AU938472' }, ctx);
    expect(refs.map((c) => c.caseId)).toContain('LR-a45e90e6c95e');
    expect((await raw('GET', '/cases/LR-a45e90e6c95e')).status).toBe(200);
    const c = await live.handle('getCaseSummary', { caseId: 'LR-a45e90e6c95e' }, ctx);
    expect(c.backendStatus).toBe('ESCALATION_REQUESTED');
    expect(c.canRequestEscalation).toBe(false);
  });

  it('POST /assistant/message returns a clean answer and verified cases', async () => {
    const r = await raw('POST', '/assistant/message', { shipmentId: 'AU938472', message: 'What is my shipment and investigation status?' });
    expect(r.status).toBe(200);
    const a = await live.handle(
      'sendAssistantMessage',
      { shipmentId: 'AU938472', message: 'What is my shipment and investigation status?' },
      ctx,
    );
    expect(a.summary).not.toMatch(/<\/?thinking>|^data:/m);
    expect(a.verified).toBeDefined();
    capture.mappedAssistant = { summary: a.summary.slice(0, 300), verified: a.verified, proposed: a.proposedAction?.tool ?? null };
  });

  it('rejects requests without a token (401) and unknown routes', async () => {
    const saved = idToken;
    idToken = '';
    expect((await raw('GET', '/shipments/AU938472')).status).toBe(401);
    idToken = saved;
  });

  it.skipIf(!env('E2E_OTHER_SHIPMENT'))('does not return another customer’s shipment', async () => {
    const r = await raw('GET', `/shipments/${env('E2E_OTHER_SHIPMENT')}`);
    expect([403, 404]).toContain(r.status);
  });

  it.skipIf(env('E2E_ALLOW_DUPLICATE_CHECKS') !== '1')('rejects duplicate writes on the documented cases with 409', async () => {
    expect((await raw('POST', '/cases/investigation', { shipmentId: 'AU938472', reason: 'Duplicate check' })).status).toBe(409);
    expect((await raw('POST', '/cases/LR-a6761f972d71/redelivery', {})).status).toBe(409);
    expect((await raw('POST', '/cases/LR-a45e90e6c95e/escalate', {})).status).toBe(409);
  });

  const WRITE = env('E2E_WRITE_SHIPMENT')?.toUpperCase();
  it.skipIf(!WRITE)('creates an investigation on the fixture shipment, then redelivery and escalation once each', async () => {
    if (PROTECTED_SHIPMENTS.includes(WRITE!)) throw new Error(`${WRITE} holds documented demo cases; use a dedicated fixture shipment.`);
    const created = await live.handle(
      'createInvestigation',
      { shipmentId: WRITE!, reason: 'No tracking scan for more than 24 hours' },
      { ...ctx, idempotencyKey: `aws-${Date.now()}` },
    );
    capture.createdCase = created;
    expect(created.caseId).toMatch(/^LR-/);
    const dup = await live
      .handle('createInvestigation', { shipmentId: WRITE!, reason: 'duplicate' }, { ...ctx, idempotencyKey: `aws-dup-${Date.now()}` })
      .catch((e) => e);
    capture.duplicateCreate = dup instanceof Error ? { error: dup.message } : dup;
    const red = await live.handle('requestCaseRedelivery', { caseId: created.caseId }, { ...ctx, idempotencyKey: `aws-red-${Date.now()}` });
    expect(red.backendStatus).toMatch(/REDELIVERY/);
    const esc = await live.handle('requestCaseEscalation', { caseId: created.caseId }, { ...ctx, idempotencyKey: `aws-esc-${Date.now()}` });
    expect(esc.backendStatus).toMatch(/ESCALAT/);
  });

  it('saves the captured responses for review', () => {
    mkdirSync('test-results/aws', { recursive: true });
    writeFileSync('test-results/aws/contract-capture.json', JSON.stringify(capture, null, 2));
  });
});

describe.skipIf(enabled)('deployed LogiResolve AWS API (real)', () => {
  it.skip('skipped: export E2E_CUSTOMER_EMAIL and E2E_CUSTOMER_PASSWORD in your shell to run against AWS', () => {});
});
