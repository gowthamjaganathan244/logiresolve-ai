import { createHash, createHmac, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
// AWS's reference SRP client, used only to prove our maths derives the same key.
import AuthenticationHelper from 'amazon-cognito-identity-js/lib/AuthenticationHelper';
import BigInteger from 'amazon-cognito-identity-js/lib/BigInteger';
import { createSrpClient, modPow, padHex, passwordAuthenticationKey, poolName, srpTestServer, srpTimestamp } from '@/lib/auth/srp';

const POOL = 'ap-southeast-2_TestPool1';
const USER = '494e1448-a0b1-705c-c66b-c22831d5b6cb';

function referenceKey(smallAHex: string, password: string, srpB: string, salt: string): Promise<Buffer> {
  const helper = new AuthenticationHelper(poolName(POOL));
  helper.smallAValue = new BigInteger(smallAHex, 16);
  helper.largeAValue = undefined;
  return new Promise((resolve, reject) =>
    helper.getLargeAValue(() =>
      helper.getPasswordAuthenticationKey(USER, password, new BigInteger(srpB, 16), new BigInteger(salt, 16), (e: unknown, k: Buffer) =>
        e ? reject(e) : resolve(Buffer.from(k)),
      ),
    ),
  );
}

/** Server side of SRP-6a with a known verifier, so the test exercises realistic B values. */
function serverValues(password: string, salt: string) {
  const { N, g, k } = srpTestServer;
  const v = srpTestServer.verifier(POOL, USER, password, salt);
  const b = BigInt('0x' + randomBytes(64).toString('hex'));
  const B = (k * v + modPow(g, b, N)) % N;
  return { B: B.toString(16), b, v };
}

describe('Cognito SRP', () => {
  it('derives the same password authentication key as the AWS reference client', async () => {
    for (let i = 0; i < 5; i++) {
      const smallA = randomBytes(128).toString('hex');
      const salt = randomBytes(16).toString('hex');
      const password = `Synthetic-${i}-${randomBytes(4).toString('hex')}`;
      const { B } = serverValues(password, salt);
      const ours = passwordAuthenticationKey({
        smallA: BigInt('0x' + smallA),
        userPoolId: POOL,
        userIdForSrp: USER,
        password,
        srpB: B,
        salt,
      });
      const theirs = await referenceKey(smallA, password, B, salt);
      expect(ours.toString('hex')).toBe(theirs.toString('hex'));
    }
  });

  it('agrees with the server-side key, and a wrong password does not', () => {
    const { N, g } = srpTestServer;
    const password = 'Correct-Horse-1';
    const salt = randomBytes(16).toString('hex');
    const { B, b, v } = serverValues(password, salt);
    const smallA = BigInt('0x' + randomBytes(128).toString('hex'));
    const A = modPow(g, smallA, N);
    const u = BigInt('0x' + sha(padHex(A) + padHex(BigInt('0x' + B))));
    const Sserver = modPow((A * modPow(v, u, N)) % N, b, N);
    const prk = createHmac('sha256', Buffer.from(padHex(u), 'hex'))
      .update(Buffer.from(padHex(Sserver), 'hex'))
      .digest();
    const serverKey = createHmac('sha256', prk)
      .update(Buffer.concat([Buffer.from('Caldera Derived Key'), Buffer.from([1])]))
      .digest()
      .subarray(0, 16);
    const ok = passwordAuthenticationKey({ smallA, userPoolId: POOL, userIdForSrp: USER, password, srpB: B, salt });
    const bad = passwordAuthenticationKey({ smallA, userPoolId: POOL, userIdForSrp: USER, password: 'wrong', srpB: B, salt });
    expect(ok.equals(serverKey)).toBe(true);
    expect(bad.equals(serverKey)).toBe(false);
  });

  it('builds PASSWORD_VERIFIER responses with the Cognito timestamp format', () => {
    expect(srpTimestamp(new Date('2026-10-05T03:04:05Z'))).toBe('Mon Oct 5 03:04:05 UTC 2026');
    const c = createSrpClient();
    const salt = randomBytes(16).toString('hex');
    const { B } = serverValues('p', salt);
    const r = c.passwordVerifier({
      userPoolId: POOL,
      userIdForSrp: USER,
      password: 'p',
      srpB: B,
      salt,
      secretBlock: 'c2VjcmV0',
      now: new Date(0),
    });
    expect(r).toMatchObject({ USERNAME: USER, PASSWORD_CLAIM_SECRET_BLOCK: 'c2VjcmV0', TIMESTAMP: 'Thu Jan 1 00:00:00 UTC 1970' });
    expect(r.PASSWORD_CLAIM_SIGNATURE).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(c.largeA).toMatch(/^[0-9a-f]+$/);
  });

  it('pads hex like the reference client', () => {
    expect(padHex(0x7fn)).toBe('7f');
    expect(padHex(0x80n)).toBe('0080');
    expect(padHex(0xabcn)).toBe('0abc');
  });
});

function sha(hex: string) {
  return createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');
}
