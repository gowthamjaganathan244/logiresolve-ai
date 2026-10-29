// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error -- plain JS test helper without type declarations
import { CLIENT_ID, MFA_CODE, PASSWORDS, POOL_ID, createMockAws } from '../../../e2e/live/mock-aws.mjs';
import { safeNext, type AuthConfig } from '@/lib/auth/config';
import { CognitoError, answerChallenge, friendlyAuthError, refresh, revoke, signIn } from '@/lib/auth/cognito';
import { needsRefresh, readSession, writeSession } from '@/lib/auth/live-session';
import { chunkCookies, joinCookies, seal, unseal } from '@/lib/auth/seal';
import { sessionFromClaims, toPublicSession } from '@/lib/auth/session';
import { tokenExp, verifyIdToken } from '@/lib/auth/tokens';

const SECRET = 'test-session-secret-0123456789abcdef';

describe('sealed cookies', () => {
  it('round-trips and rejects tampering, other purposes and short secrets', () => {
    const s = seal({ a: 1 }, SECRET, 'session');
    expect(unseal(s, SECRET, 'session')).toEqual({ a: 1 });
    expect(unseal(s, SECRET, 'pending')).toBeNull();
    expect(unseal(s, SECRET + 'x', 'session')).toBeNull();
    const flipped = s.slice(0, -3) + (s.slice(-3) === 'AAA' ? 'BBB' : 'AAA');
    expect(unseal(flipped, SECRET, 'session')).toBeNull();
    expect(unseal('garbage', SECRET, 'session')).toBeNull();
    expect(() => seal({}, 'short', 'session')).toThrow(/32 characters/);
  });

  it('splits large values across cookies and clears unused slots', () => {
    const big = 'x'.repeat(9000);
    const writes = chunkCookies('lr_session', big, 60);
    expect(writes.filter((w) => w.maxAge > 0)).toHaveLength(3);
    expect(writes.every((w) => w.value.length <= 3800)).toBe(true);
    const jar = Object.fromEntries(writes.filter((w) => w.maxAge > 0).map((w) => [w.name, w.value]));
    expect(joinCookies('lr_session', (n) => jar[n])).toBe(big);
    expect(chunkCookies('lr_session', null, 0).every((w) => w.maxAge === 0)).toBe(true);
  });
});

describe('safe redirects', () => {
  it.each([
    ['/track/AU938472', '/track/AU938472'],
    ['/ops/cases?status=OPEN', '/ops/cases?status=OPEN'],
    ['//evil.example', '/'],
    ['/\\evil.example', '/'],
    ['https://evil.example/x', '/'],
    ['javascript:alert(1)', '/'],
    ['/api/v1/cases', '/'],
    ['/login', '/'],
    ['', '/'],
    [undefined, '/'],
  ])('%s → %s', (input, out) => expect(safeNext(input)).toBe(out));
});

describe('Cognito sign-in against a mock user pool (independent SRP server)', () => {
  const mock = createMockAws();
  let cfg: AuthConfig;
  beforeAll(async () => {
    const base = await mock.start();
    cfg = {
      region: 'ap-southeast-2',
      userPoolId: POOL_ID,
      clientId: CLIENT_ID,
      idpEndpoint: `${base}/cognito/`,
      issuer: `${base}/issuer`,
      jwksUri: `${base}/issuer/.well-known/jwks.json`,
      sessionSecret: SECRET,
      sessionMaxHours: 12,
      secureCookies: false,
    };
  });
  afterAll(() => mock.stop());

  it('signs a customer in with SRP and verifies the ID token', async () => {
    const step = await signIn(cfg, 'customer@example.test', PASSWORDS.customer);
    expect(step.kind).toBe('done');
    if (step.kind !== 'done') return;
    const claims = await verifyIdToken(cfg, step.tokens.idToken);
    expect(claims['custom:customer_id']).toBe('CUST-104');
    const s = sessionFromClaims(claims, step.tokens.idToken);
    expect(s).toMatchObject({ role: 'customer', kind: 'cognito', customerId: 'CUST-104' });
    // The browser never gets tokens.
    expect(JSON.stringify(toPublicSession(s))).not.toContain(step.tokens.idToken.slice(0, 20));
  });

  it('signs in a user who is in all four groups and lists every role they may use', async () => {
    const step = await signIn(cfg, 'all@example.test', PASSWORDS.all);
    if (step.kind !== 'done') throw new Error(`expected tokens, got ${step.kind}`);
    const claims = await verifyIdToken(cfg, step.tokens.idToken);
    expect(sessionFromClaims(claims, step.tokens.idToken, 'lead')).toMatchObject({
      role: 'lead',
      allowedRoles: ['customer', 'agent', 'lead', 'admin'],
    });
  });

  it('rejects a wrong password and an unknown user with the same message', async () => {
    const a = await signIn(cfg, 'customer@example.test', 'wrong-password').catch((e) => e);
    const b = await signIn(cfg, 'nobody@example.test', 'whatever').catch((e) => e);
    expect(a).toBeInstanceOf(CognitoError);
    expect(friendlyAuthError(a)).toEqual(friendlyAuthError(b));
    expect(friendlyAuthError(a).status).toBe(401);
  });

  it('requires the MFA code for staff and maps groups to roles', async () => {
    const step = await signIn(cfg, 'agent@example.test', PASSWORDS.agent);
    expect(step.kind === 'challenge' && step.pending.challenge).toBe('SOFTWARE_TOKEN_MFA');
    if (step.kind !== 'challenge') return;
    await expect(answerChallenge(cfg, step.pending, { code: '000000' })).rejects.toMatchObject({ type: 'CodeMismatchException' });
    const again = await signIn(cfg, 'agent@example.test', PASSWORDS.agent);
    if (again.kind !== 'challenge') throw new Error('expected MFA');
    const done = await answerChallenge(cfg, again.pending, { code: MFA_CODE });
    if (done.kind !== 'done') throw new Error('expected tokens');
    const s = sessionFromClaims(await verifyIdToken(cfg, done.tokens.idToken), done.tokens.idToken);
    expect(s.role).toBe('agent');
    expect(s.customerId).toBeUndefined();
  });

  it('handles a forced new password', async () => {
    const step = await signIn(cfg, 'newpw@example.test', PASSWORDS.newpw);
    if (step.kind !== 'challenge') throw new Error('expected challenge');
    expect(step.pending.challenge).toBe('NEW_PASSWORD_REQUIRED');
    await expect(answerChallenge(cfg, step.pending, { newPassword: 'short' })).rejects.toMatchObject({ type: 'InvalidPasswordException' });
    const step2 = await signIn(cfg, 'newpw@example.test', PASSWORDS.newpw);
    if (step2.kind !== 'challenge') throw new Error('expected challenge');
    const done = await answerChallenge(cfg, step2.pending, { newPassword: 'A-Brand-New-Password-1' });
    expect(done.kind).toBe('done');
  });

  it('refreshes tokens, and revoked refresh tokens stop working', async () => {
    const step = await signIn(cfg, 'customer@example.test', PASSWORDS.customer);
    if (step.kind !== 'done') throw new Error('expected tokens');
    const next = await refresh(cfg, step.tokens.refreshToken);
    expect(next.refreshToken).toBe(step.tokens.refreshToken);
    expect(await verifyIdToken(cfg, next.idToken)).toMatchObject({ token_use: 'id' });
    expect(await revoke(cfg, step.tokens.refreshToken)).toBe(true);
    await expect(refresh(cfg, step.tokens.refreshToken)).rejects.toMatchObject({ type: 'NotAuthorizedException' });
  });

  it('rejects tokens from another issuer or audience', async () => {
    const step = await signIn(cfg, 'customer@example.test', PASSWORDS.customer);
    if (step.kind !== 'done') throw new Error('expected tokens');
    await expect(verifyIdToken({ ...cfg, clientId: 'another-client' }, step.tokens.idToken)).rejects.toThrow();
    await expect(verifyIdToken(cfg, step.tokens.accessToken)).rejects.toThrow();
  });

  it('stores the session sealed, expires it absolutely and knows when to refresh', async () => {
    const step = await signIn(cfg, 'customer@example.test', PASSWORDS.customer);
    if (step.kind !== 'done') throw new Error('expected tokens');
    const jar = Object.fromEntries(
      writeSession(cfg, step.tokens)
        .filter((w) => w.maxAge > 0)
        .map((w) => [w.name, w.value]),
    );
    expect(Object.values(jar).join('')).not.toContain(step.tokens.refreshToken);
    const s = readSession(cfg, (n) => jar[n]);
    expect(s?.idToken).toBe(step.tokens.idToken);
    expect(needsRefresh(s!)).toBe(false);
    expect(needsRefresh(s!, tokenExp(s!.idToken) * 1000 - 60_000)).toBe(true);
    const expired = Object.fromEntries(
      writeSession(cfg, step.tokens, Date.now() - 1)
        .filter((w) => w.maxAge > 0)
        .map((w) => [w.name, w.value]),
    );
    expect(readSession(cfg, (n) => expired[n])).toBeNull();
  });
});

describe('roles from groups', () => {
  const claims = (groups?: string[]) => ({ sub: 's', iss: 'i', aud: 'a', token_use: 'id' as const, exp: 0, 'cognito:groups': groups });
  it('uses the highest group and falls back to the least-privileged customer view', () => {
    expect(sessionFromClaims(claims(['logiresolve-support-agents', 'logiresolve-operations-leads']), 't').role).toBe('lead');
    expect(sessionFromClaims(claims(['logiresolve-administrators']), 't').role).toBe('admin');
    expect(sessionFromClaims(claims(['some-other-group']), 't').role).toBe('customer');
    expect(sessionFromClaims(claims(), 't').role).toBe('customer');
  });
});
