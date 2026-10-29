/**
 * Cognito Secure Remote Password (SRP-6a) client maths for the USER_SRP_AUTH flow.
 *
 * The password never leaves this server: Cognito only receives A and a signature derived from the
 * shared key. Constants and padding rules match AWS's reference client (amazon-cognito-identity-js
 * AuthenticationHelper); src/tests/unit/srp.test.ts checks the two produce identical keys.
 */
import { createHash, createHmac, randomBytes } from 'node:crypto';

const N = BigInt(
  '0x' +
    'FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B139B22514A08798E3404DD' +
    'EF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7ED' +
    'EE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3DC2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F' +
    '83655D23DCA3AD961C62F356208552BB9ED529077096966D670C354E4ABC9804F1746C08CA18217C32905E462E36CE3B' +
    'E39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9DE2BCBF6955817183995497CEA956AE515D2261898FA0510' +
    '15728E5A8AAAC42DAD33170D04507A33A85521ABDF1CBA64ECFB850458DBEF0A8AEA71575D060C7DB3970F85A6E1E4C7' +
    'ABF5AE8CDB0933D71E8C94E04A25619DCEE3D2261AD2EE6BF12FFA06D98A0864D87602733EC86A64521F2B18177B200C' +
    'BBE117577A615D6C770988C0BAD946E208E24FA074E5AB3143DB5BFCE0FD108E4B82D120A93AD2CAFFFFFFFFFFFFFFFF',
);
const g = 2n;

export function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n;
  let b = ((base % mod) + mod) % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return result;
}

/** Hex of a non-negative integer, even length, with a leading 00 when the top bit is set (two's complement positive). */
export function padHex(n: bigint): string {
  let hex = n.toString(16);
  if (hex.length % 2) hex = '0' + hex;
  return /^[89a-f]/i.test(hex) ? '00' + hex : hex;
}
const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest();
const hexHash = (hex: string) => sha256(Buffer.from(hex, 'hex')).toString('hex');
const big = (hex: string) => BigInt('0x' + hex);

const k = big(hexHash(padHex(N) + padHex(g)));

/** Pool name as Cognito uses it in SRP: the part of the user pool ID after the underscore. */
export const poolName = (userPoolId: string) => userPoolId.split('_')[1] ?? userPoolId;

export interface SrpClient {
  /** SRP_A sent with InitiateAuth. */
  largeA: string;
  /** Builds the PASSWORD_VERIFIER challenge responses. */
  passwordVerifier(input: {
    userPoolId: string;
    userIdForSrp: string;
    password: string;
    srpB: string;
    salt: string;
    secretBlock: string;
    now?: Date;
  }): Record<string, string>;
}

/** The HKDF key both sides derive. Exposed for the compatibility test. */
export function passwordAuthenticationKey(p: {
  smallA: bigint;
  userPoolId: string;
  userIdForSrp: string;
  password: string;
  srpB: string;
  salt: string;
}): Buffer {
  const A = modPow(g, p.smallA, N);
  const B = big(p.srpB);
  if (B % N === 0n) throw new Error('SRP: invalid server value.');
  const u = big(hexHash(padHex(A) + padHex(B)));
  if (u === 0n) throw new Error('SRP: invalid scrambling parameter.');
  const userHash = sha256(`${poolName(p.userPoolId)}${p.userIdForSrp}:${p.password}`).toString('hex');
  const x = big(hexHash(padHex(big(p.salt)) + userHash));
  const base = (((B - k * modPow(g, x, N)) % N) + N) % N;
  const S = modPow(base, p.smallA + u * x, N);
  // HKDF-SHA256 (single block), info "Caldera Derived Key", 16 bytes.
  const prk = createHmac('sha256', Buffer.from(padHex(u), 'hex'))
    .update(Buffer.from(padHex(S), 'hex'))
    .digest();
  return createHmac('sha256', prk)
    .update(Buffer.concat([Buffer.from('Caldera Derived Key', 'utf8'), Buffer.from([1])]))
    .digest()
    .subarray(0, 16);
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n: number) => String(n).padStart(2, '0');
/** "Tue Oct 28 03:04:05 UTC 2026": day of month unpadded, as Cognito expects. */
export const srpTimestamp = (d: Date) =>
  `${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())} UTC ${d.getUTCFullYear()}`;

export function createSrpClient(smallA: bigint = big(randomBytes(128).toString('hex'))): SrpClient {
  const A = modPow(g, smallA, N);
  if (A % N === 0n) throw new Error('SRP: invalid client value.');
  return {
    largeA: A.toString(16),
    passwordVerifier({ userPoolId, userIdForSrp, password, srpB, salt, secretBlock, now = new Date() }) {
      const key = passwordAuthenticationKey({ smallA, userPoolId, userIdForSrp, password, srpB, salt });
      const timestamp = srpTimestamp(now);
      const signature = createHmac('sha256', key)
        .update(
          Buffer.concat([
            Buffer.from(poolName(userPoolId), 'utf8'),
            Buffer.from(userIdForSrp, 'utf8'),
            Buffer.from(secretBlock, 'base64'),
            Buffer.from(timestamp, 'utf8'),
          ]),
        )
        .digest('base64');
      return {
        USERNAME: userIdForSrp,
        PASSWORD_CLAIM_SECRET_BLOCK: secretBlock,
        PASSWORD_CLAIM_SIGNATURE: signature,
        TIMESTAMP: timestamp,
      };
    },
  };
}

/** Test-only SRP server maths (used by the mock Cognito in tests). */
export const srpTestServer = {
  N,
  g,
  k,
  verifier(userPoolId: string, userIdForSrp: string, password: string, saltHex: string) {
    const userHash = sha256(`${poolName(userPoolId)}${userIdForSrp}:${password}`).toString('hex');
    const x = big(hexHash(padHex(big(saltHex)) + userHash));
    return modPow(g, x, N);
  },
};
