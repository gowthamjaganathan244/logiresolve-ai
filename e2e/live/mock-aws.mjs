/**
 * Local stand-in for the deployed AWS pieces, for automated tests only:
 * - Cognito user pools API: USER_SRP_AUTH (independent SRP-6a server maths that checks the
 *   client's proof), SOFTWARE_TOKEN_MFA, NEW_PASSWORD_REQUIRED, REFRESH_TOKEN_AUTH, RevokeToken,
 *   ForgotPassword/ConfirmForgotPassword; RS256 ID tokens and a JWKS.
 * - The eight API Gateway routes behind a Cognito-style authorizer, with customer ownership
 *   (custom:customer_id) and 409 duplicate rules like the deployed Lambdas.
 *
 * It mimics documented behaviour; it is NOT evidence about the real API's response shapes.
 * Run directly: node e2e/live/mock-aws.mjs   (PORT, MOCK_TOKEN_TTL_S)
 */
import {
  createHash,
  createHmac,
  createSign,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  timingSafeEqual,
  createVerify,
} from 'node:crypto';
import { createServer } from 'node:http';

export const POOL_ID = 'ap-southeast-2_MockPool1';
export const CLIENT_ID = 'mockwebclient000000000000';
export const PASSWORDS = {
  all: 'Synthetic-AllRoles-1!',
  customer: 'Synthetic-Customer-1!',
  other: 'Synthetic-Other-1!',
  agent: 'Synthetic-Agent-1!',
  admin: 'Synthetic-Admin-1!',
  lead: 'Synthetic-Lead-1!',
  newpw: 'Temporary-Pass-1!',
};
export const MFA_CODE = '123456';
export const RESET_CODE = '654321';

/* ---------- SRP-6a server (independent of src/lib/auth/srp.ts) ---------- */
const N = BigInt(
  '0xFFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B139B22514A08798E3404DDEF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7EDEE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3DC2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F83655D23DCA3AD961C62F356208552BB9ED529077096966D670C354E4ABC9804F1746C08CA18217C32905E462E36CE3BE39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9DE2BCBF6955817183995497CEA956AE515D2261898FA051015728E5A8AAAC42DAD33170D04507A33A85521ABDF1CBA64ECFB850458DBEF0A8AEA71575D060C7DB3970F85A6E1E4C7ABF5AE8CDB0933D71E8C94E04A25619DCEE3D2261AD2EE6BF12FFA06D98A0864D87602733EC86A64521F2B18177B200CBBE117577A615D6C770988C0BAD946E208E24FA074E5AB3143DB5BFCE0FD108E4B82D120A93AD2CAFFFFFFFFFFFFFFFF',
);
const g = 2n;
const pad = (n) => {
  let h = n.toString(16);
  if (h.length % 2) h = '0' + h;
  return /^[89a-f]/i.test(h) ? '00' + h : h;
};
const H = (buf) => createHash('sha256').update(buf).digest();
const Hhex = (hex) => BigInt('0x' + H(Buffer.from(hex, 'hex')).toString('hex'));
const pow = (b, e, m) => {
  let r = 1n;
  b %= m;
  while (e > 0n) {
    if (e & 1n) r = (r * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return r;
};
const k = Hhex(pad(N) + pad(g));
const poolName = POOL_ID.split('_')[1];
function verifierFor(sub, password, saltHex) {
  const inner = H(`${poolName}${sub}:${password}`).toString('hex');
  return pow(g, Hhex(pad(BigInt('0x' + saltHex)) + inner), N);
}

/* ---------- tokens ---------- */
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KID = 'mock-key-1';
const b64u = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');

export function createMockAws({ port = 0, tokenTtlS = Number(process.env.MOCK_TOKEN_TTL_S ?? 3600) } = {}) {
  let base = '';
  const issuer = () => `${base}/issuer`;
  const stats = { initiateSrp: 0, refresh: 0, revoked: 0, apiCalls: [] };

  const sign = (claims) => {
    const header = b64u({ alg: 'RS256', kid: KID, typ: 'JWT' });
    const body = b64u(claims);
    const s = createSign('RSA-SHA256').update(`${header}.${body}`).sign(privateKey).toString('base64url');
    return `${header}.${body}.${s}`;
  };
  const verifyJwt = (t) => {
    const [h, p, s] = String(t || '').split('.');
    if (!h || !p || !s) return null;
    const ok = createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, Buffer.from(s, 'base64url'));
    if (!ok) return null;
    const c = JSON.parse(Buffer.from(p, 'base64url').toString());
    if (c.exp * 1000 < Date.now() || c.iss !== issuer() || c.token_use !== 'id' || c.aud !== CLIENT_ID) return null;
    return c;
  };

  const mkUser = (email, password, extra) => {
    const salt = randomBytes(16).toString('hex');
    const sub = randomUUID();
    return { email, sub, salt, password, v: verifierFor(sub, password, salt), groups: [], ...extra };
  };
  let users;
  const resetUsers = () => {
    users = [
      mkUser('customer@example.test', PASSWORDS.customer, {
        name: 'Test Customer',
        customerId: 'CUST-104',
        groups: ['logiresolve-customers'],
      }),
      mkUser('other@example.test', PASSWORDS.other, { name: 'Other Customer', customerId: 'CUST-200', groups: ['logiresolve-customers'] }),
      mkUser('agent@example.test', PASSWORDS.agent, { name: 'Test Agent', groups: ['logiresolve-support-agents'], mfa: true }),
      mkUser('admin@example.test', PASSWORDS.admin, { name: 'Test Admin', groups: ['logiresolve-administrators'], mfa: true }),
      mkUser('lead@example.test', PASSWORDS.lead, { name: 'Test Lead', groups: ['logiresolve-operations-leads'] }),
      mkUser('all@example.test', PASSWORDS.all, {
        name: 'All Roles Tester',
        customerId: 'CUST-104',
        groups: ['logiresolve-customers', 'logiresolve-support-agents', 'logiresolve-operations-leads', 'logiresolve-administrators'],
      }),
      mkUser('newpw@example.test', PASSWORDS.newpw, {
        name: 'New Customer',
        customerId: 'CUST-104',
        groups: ['logiresolve-customers'],
        mustChange: true,
      }),
    ];
  };
  resetUsers();
  const pendingSrp = new Map();
  const sessions = new Map();
  const refreshTokens = new Map();

  const issue = (u, refreshToken) => {
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      sub: u.sub,
      iss: issuer(),
      aud: CLIENT_ID,
      token_use: 'id',
      auth_time: now,
      iat: now,
      exp: now + tokenTtlS,
      email: u.email,
      name: u.name,
      'cognito:username': u.sub,
      ...(u.groups.length ? { 'cognito:groups': u.groups } : {}),
      ...(u.customerId ? { 'custom:customer_id': u.customerId } : {}),
    };
    const rt = refreshToken ?? `rt.${randomBytes(24).toString('hex')}`;
    refreshTokens.set(rt, u.sub);
    return {
      AuthenticationResult: {
        IdToken: sign(claims),
        AccessToken: sign({ ...claims, token_use: 'access', client_id: CLIENT_ID }),
        ...(refreshToken ? {} : { RefreshToken: rt }),
        ExpiresIn: tokenTtlS,
        TokenType: 'Bearer',
      },
    };
  };
  const challenge = (u, name, params = {}) => {
    const session = randomBytes(32).toString('base64');
    sessions.set(session, { sub: u.sub, name, at: Date.now() });
    return { ChallengeName: name, Session: session, ChallengeParameters: { USER_ID_FOR_SRP: u.sub, ...params } };
  };
  const afterPassword = (u) =>
    u.mustChange
      ? challenge(u, 'NEW_PASSWORD_REQUIRED', { requiredAttributes: '[]', userAttributes: '{}' })
      : u.mfa
        ? challenge(u, 'SOFTWARE_TOKEN_MFA')
        : issue(u);
  const err = (type, message, status = 400) => ({ status, body: { __type: type, message } });

  function cognito(target, b) {
    switch (target) {
      case 'InitiateAuth': {
        if (b.ClientId !== CLIENT_ID) return err('ResourceNotFoundException', 'User pool client does not exist.');
        if (b.AuthFlow === 'USER_SRP_AUTH') {
          stats.initiateSrp++;
          const u = users.find((x) => x.email === String(b.AuthParameters?.USERNAME).toLowerCase());
          const A = BigInt('0x' + b.AuthParameters.SRP_A);
          if (A % N === 0n) return err('InvalidParameterException', 'Invalid SRP_A');
          // Unknown users get a plausible challenge, like Cognito with user-existence errors prevented.
          const fake = !u;
          const salt = u?.salt ?? randomBytes(16).toString('hex');
          const v = u?.v ?? pow(g, BigInt('0x' + randomBytes(32).toString('hex')), N);
          const bb = BigInt('0x' + randomBytes(64).toString('hex'));
          const B = (k * v + pow(g, bb, N)) % N;
          const secretBlock = randomBytes(64).toString('base64');
          const sub = u?.sub ?? randomUUID();
          pendingSrp.set(secretBlock, { sub, A, B, b: bb, v, fake });
          return {
            ChallengeName: 'PASSWORD_VERIFIER',
            ChallengeParameters: { SALT: salt, SRP_B: B.toString(16), SECRET_BLOCK: secretBlock, USER_ID_FOR_SRP: sub, USERNAME: sub },
          };
        }
        if (b.AuthFlow === 'REFRESH_TOKEN_AUTH') {
          stats.refresh++;
          const sub = refreshTokens.get(b.AuthParameters?.REFRESH_TOKEN);
          const u = sub && users.find((x) => x.sub === sub);
          if (!u) return err('NotAuthorizedException', 'Invalid Refresh Token');
          return issue(u, b.AuthParameters.REFRESH_TOKEN);
        }
        return err('InvalidParameterException', `${b.AuthFlow} flow not enabled for this client`);
      }
      case 'RespondToAuthChallenge': {
        if (b.ChallengeName === 'PASSWORD_VERIFIER') {
          const r = b.ChallengeResponses ?? {};
          const st = pendingSrp.get(r.PASSWORD_CLAIM_SECRET_BLOCK);
          pendingSrp.delete(r.PASSWORD_CLAIM_SECRET_BLOCK);
          if (!st || st.fake || r.USERNAME !== st.sub) return err('NotAuthorizedException', 'Incorrect username or password.');
          const u = Hhex(pad(st.A) + pad(st.B));
          const S = pow((st.A * pow(st.v, u, N)) % N, st.b, N);
          const prk = createHmac('sha256', Buffer.from(pad(u), 'hex'))
            .update(Buffer.from(pad(S), 'hex'))
            .digest();
          const key = createHmac('sha256', prk)
            .update(Buffer.concat([Buffer.from('Caldera Derived Key'), Buffer.from([1])]))
            .digest()
            .subarray(0, 16);
          const expected = createHmac('sha256', key)
            .update(
              Buffer.concat([
                Buffer.from(poolName),
                Buffer.from(st.sub),
                Buffer.from(r.PASSWORD_CLAIM_SECRET_BLOCK, 'base64'),
                Buffer.from(r.TIMESTAMP),
              ]),
            )
            .digest();
          const got = Buffer.from(r.PASSWORD_CLAIM_SIGNATURE ?? '', 'base64');
          if (
            got.length !== expected.length ||
            !timingSafeEqual(got, expected) ||
            !/^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2} \d\d:\d\d:\d\d UTC \d{4}$/.test(r.TIMESTAMP)
          )
            return err('NotAuthorizedException', 'Incorrect username or password.');
          return afterPassword(users.find((x) => x.sub === st.sub));
        }
        const s = sessions.get(b.Session);
        if (!s || s.name !== b.ChallengeName || Date.now() - s.at > 180_000)
          return err('NotAuthorizedException', 'Invalid session for the user, session is expired.');
        const u = users.find((x) => x.sub === s.sub);
        if (b.ChallengeName === 'SOFTWARE_TOKEN_MFA') {
          if (b.ChallengeResponses?.SOFTWARE_TOKEN_MFA_CODE !== MFA_CODE)
            return err('CodeMismatchException', 'Invalid code received for user');
          sessions.delete(b.Session);
          return issue(u);
        }
        if (b.ChallengeName === 'NEW_PASSWORD_REQUIRED') {
          const np = String(b.ChallengeResponses?.NEW_PASSWORD ?? '');
          if (np.length < 12) return err('InvalidPasswordException', 'Password does not conform to policy');
          sessions.delete(b.Session);
          u.password = np;
          u.v = verifierFor(u.sub, np, u.salt);
          u.mustChange = false;
          return issue(u);
        }
        return err('InvalidParameterException', 'Unsupported challenge');
      }
      case 'RevokeToken':
        if (refreshTokens.delete(b.Token)) stats.revoked++;
        return {};
      case 'ForgotPassword':
        return { CodeDeliveryDetails: { AttributeName: 'email', DeliveryMedium: 'EMAIL', Destination: 'c***@e***' } };
      case 'ConfirmForgotPassword': {
        const u = users.find((x) => x.email === String(b.Username).toLowerCase());
        if (b.ConfirmationCode !== RESET_CODE || !u)
          return err('CodeMismatchException', 'Invalid verification code provided, please try again.');
        if (String(b.Password).length < 12) return err('InvalidPasswordException', 'Password does not conform to policy');
        u.password = b.Password;
        u.v = verifierFor(u.sub, b.Password, u.salt);
        return {};
      }
      default:
        return err('InvalidParameterException', `Unsupported operation ${target}`);
    }
  }

  /* ---------- API data (synthetic) ---------- */
  let data;
  // pythonStaff: behave like the deployed Python staff Lambda as far as we know it: only the three list
  // routes exist (detail routes answer API Gateway's 403 "Missing Authentication Token") and the
  // responses use different field names. Turned on per test with POST /__mock/config.
  let mode = { pythonStaff: false };
  const failedOnce = new Set();
  const resetData = () => {
    const at = (h) => new Date(Date.now() - h * 3600_000).toISOString();
    data = {
      shipments: {
        AU938472: {
          shipmentId: 'AU938472',
          customerId: 'CUST-104',
          status: 'IN_TRANSIT',
          origin: 'Sydney NSW',
          destination: 'Melbourne VIC',
          serviceLevel: 'EXPRESS',
          lastScanAt: at(54),
          lastLocation: 'Sydney Parcel Facility',
        },
        AU938473: {
          shipmentId: 'AU938473',
          customerId: 'CUST-104',
          status: 'DELIVERY_EXCEPTION',
          origin: 'Brisbane QLD',
          destination: 'Sydney NSW',
          serviceLevel: 'STANDARD',
          lastScanAt: at(20),
        },
        AU900001: {
          shipmentId: 'AU900001',
          customerId: 'CUST-104',
          status: 'IN_TRANSIT',
          origin: 'Perth WA',
          destination: 'Adelaide SA',
          serviceLevel: 'EXPRESS',
          lastScanAt: at(40),
          lastLocation: 'Perth Hub',
        },
        // Event-handling fixtures (CUST-104): other field names and nesting; a genuinely empty history; a failing events route.
        AU900002: {
          shipmentId: 'AU900002',
          customerId: 'CUST-104',
          status: 'IN_TRANSIT',
          origin: 'Brisbane QLD',
          destination: 'Sydney NSW',
          serviceType: 'EXPRESS',
          lastScanAt: at(3),
          lastLocation: 'Brisbane Hub',
          expectedDelivery: at(-30).slice(0, 10),
        },
        AU900003: { shipmentId: 'AU900003', customerId: 'CUST-104', status: 'CREATED', origin: 'Hobart TAS', destination: 'Darwin NT' },
        AU900004: {
          shipmentId: 'AU900004',
          customerId: 'CUST-104',
          status: 'IN_TRANSIT',
          origin: 'Adelaide SA',
          destination: 'Perth WA',
          lastScanAt: at(5),
          eventsFail: true,
        },
        AU938999: {
          shipmentId: 'AU938999',
          customerId: 'CUST-200',
          status: 'IN_TRANSIT',
          origin: 'Hobart TAS',
          destination: 'Darwin NT',
          serviceLevel: 'STANDARD',
          lastScanAt: at(5),
        },
        AU999500: { shipmentId: 'AU999500', customerId: 'CUST-104', status: 'IN_TRANSIT', fail: 500 },
        AU999504: { shipmentId: 'AU999504', customerId: 'CUST-104', status: 'IN_TRANSIT', slowMs: 6000 },
      },
      events: {
        AU938472: [
          { timestamp: at(54), description: 'Arrived at sorting facility', location: 'Sydney Parcel Facility' },
          { timestamp: at(60), description: 'Picked up', location: 'Sydney NSW' },
        ],
        AU900001: [{ timestamp: at(40), description: 'Picked up', location: 'Perth WA' }],
        AU938473: [{ timestamp: at(20), eventType: 'DELIVERY_EXCEPTION', location: 'Sydney NSW' }],
        AU900002: [
          { occurredAt: { S: at(3) }, status: { S: 'ARRIVED_AT_FACILITY' }, location: { city: 'Brisbane', state: 'QLD' } },
          { occurredAt: at(20), status: 'PICKED_UP' },
          { SK: `EVENT#${at(22)}#01`, description: 'Label created' },
          { description: 'Customs check passed' },
        ],
        AU900003: [],
      },
      cases: {
        'LR-a45e90e6c95e': {
          caseId: 'LR-a45e90e6c95e',
          shipmentId: 'AU938472',
          customerId: 'CUST-104',
          caseType: 'INVESTIGATION',
          status: 'ESCALATION_REQUESTED',
          reason: 'No tracking scan for more than 24 hours',
          createdAt: at(30),
          updatedAt: at(10),
        },
        'LR-a6761f972d71': {
          caseId: 'LR-a6761f972d71',
          shipmentId: 'AU938473',
          customerId: 'CUST-104',
          caseType: 'INVESTIGATION',
          status: 'REDELIVERY_REQUESTED',
          reason: 'Delivery exception',
          createdAt: at(18),
          updatedAt: at(12),
        },
        'LR-0th3rcu5t0m': {
          caseId: 'LR-0th3rcu5t0m',
          shipmentId: 'AU938999',
          customerId: 'CUST-200',
          caseType: 'INVESTIGATION',
          status: 'OPEN',
          createdAt: at(2),
        },
      },
    };
  };
  resetData();

  async function api(method, path, claims, body) {
    const cust = claims['custom:customer_id'];
    const owned = (s) => s && cust && s.customerId === cust;
    let m;
    if ((m = path.match(/^\/shipments\/([^/]+)(\/events|\/cases)?$/)) && method === 'GET') {
      const s = data.shipments[m[1]];
      if (!s) return { status: 404, body: { message: 'Shipment not found' } };
      if (!owned(s)) return { status: 403, body: { message: 'Forbidden' } };
      if (s.slowMs) await new Promise((r) => setTimeout(r, s.slowMs));
      if (s.fail) return { status: s.fail, body: { message: 'Internal server error: stack trace hidden' } };
      if (m[2] === '/events') {
        if (s.eventsFail) return { status: 500, body: { message: 'Internal server error' } };
        // AU900002 answers in a different envelope ({ items }) to prove the mapper reads it.
        return s.shipmentId === 'AU900002'
          ? { status: 200, body: { items: data.events.AU900002, count: data.events.AU900002.length } }
          : { status: 200, body: { shipmentId: s.shipmentId, events: data.events[s.shipmentId] ?? [] } };
      }
      if (m[2] === '/cases')
        return {
          status: 200,
          body: {
            shipmentId: s.shipmentId,
            cases: Object.values(data.cases)
              .filter((c) => c.shipmentId === s.shipmentId)
              .map(({ customerId: _owner, ...c }) => c),
          },
        };
      const { fail: _fail, slowMs: _slow, ...view } = s;
      return { status: 200, body: { shipment: view } };
    }
    if ((m = path.match(/^\/cases\/([^/]+)$/)) && method === 'GET') {
      const c = data.cases[m[1]];
      if (!c) return { status: 404, body: { message: 'Case not found' } };
      if (!owned(c)) return { status: 403, body: { message: 'Forbidden' } };
      return { status: 200, body: { case: c } };
    }
    if (path === '/cases/investigation' && method === 'POST') {
      const s = data.shipments[body.shipmentId];
      if (!s) return { status: 404, body: { message: 'Shipment not found' } };
      if (!owned(s)) return { status: 403, body: { message: 'Forbidden' } };
      if (!body.reason) return { status: 400, body: { message: 'reason is required' } };
      const open = Object.values(data.cases).find((c) => c.shipmentId === s.shipmentId && !['RESOLVED', 'CLOSED'].includes(c.status));
      if (open)
        return { status: 409, body: { message: 'An open investigation already exists for this shipment', existingCaseId: open.caseId } };
      const caseId = 'LR-' + randomBytes(6).toString('hex');
      const now = new Date().toISOString();
      data.cases[caseId] = {
        caseId,
        shipmentId: s.shipmentId,
        customerId: s.customerId,
        caseType: 'INVESTIGATION',
        status: 'INVESTIGATION_OPEN',
        reason: body.reason,
        createdAt: now,
        updatedAt: now,
      };
      return { status: 201, body: { caseId, status: 'INVESTIGATION_OPEN', shipmentId: s.shipmentId } };
    }
    if ((m = path.match(/^\/cases\/([^/]+)\/(redelivery|escalate)$/)) && method === 'POST') {
      const c = data.cases[m[1]];
      if (!c) return { status: 404, body: { message: 'Case not found' } };
      if (!owned(c)) return { status: 403, body: { message: 'Forbidden' } };
      const next = m[2] === 'redelivery' ? 'REDELIVERY_REQUESTED' : 'ESCALATION_REQUESTED';
      const flag = m[2] === 'redelivery' ? 'redeliveryRequestedAt' : 'escalationRequestedAt';
      if (c.status === next || c[flag]) return { status: 409, body: { message: `${m[2]} already requested` } };
      c.status = next;
      c[flag] = c.updatedAt = new Date().toISOString();
      return { status: 200, body: { caseId: c.caseId, status: c.status } };
    }
    if (path === '/assistant/message' && method === 'POST') {
      const s = data.shipments[body.shipmentId];
      if (!s) return { status: 404, body: { message: 'Shipment not found' } };
      if (!owned(s)) return { status: 403, body: { message: 'Forbidden' } };
      if (/FAIL500/.test(body.message))
        return { status: 502, body: { message: 'AgentCore runtime error with internal ARN arn:aws:bedrock-agentcore:...' } };
      // FAILONCE: the first attempt fails, a retry of the same message succeeds. SLOW: answers after 1.5 s.
      if (/FAILONCE/.test(body.message) && !failedOnce.has(body.message)) {
        failedOnce.add(body.message);
        return { status: 502, body: { message: 'Temporary error' } };
      }
      if (/SLOW/.test(body.message)) await new Promise((r) => setTimeout(r, 1500));
      const cases = Object.values(data.cases)
        .filter((c) => c.shipmentId === s.shipmentId)
        .map((c) => ({ caseId: c.caseId, status: c.status, caseType: c.caseType }));
      return {
        status: 200,
        body: {
          shipmentId: s.shipmentId,
          // Written like the deployed Nova Lite agent tends to write: an email, with an SOP citation and a movement claim.
          answer: `<thinking>Call get_demo_shipment then search_logistics_policies.</thinking>Dear Customer,\n\nThank you for reaching out to us. Your shipment ${s.shipmentId} is ${s.status.replace(/_/g, ' ').toLowerCase()}. Under SOP-001, an Express parcel with no scan for over 24 hours can be investigated. Your parcel hasn't moved since it reached the facility. You can check your case status in the app at any time.\n\nBest regards,\nLogiResolve Customer Support Team`,
          verifiedCases: cases,
          caseStatusChecked: true,
          aiAnswerFiltered: /IGNORE PREVIOUS/i.test(body.message),
        },
      };
    }
    if (path.startsWith('/staff/')) {
      // Same rules as aws/staff-api/index.mjs: staff groups read; administrators create test shipments.
      const groups = claims['cognito:groups'] ?? [];
      if (!groups.some((g) => ['logiresolve-support-agents', 'logiresolve-operations-leads', 'logiresolve-administrators'].includes(g)))
        return { status: 403, body: { message: 'Staff access only (support agents, operations leads, administrators).' } };
      const strip = ({ fail: _f, slowMs: _s, ...x }) => x;
      const openOf = (sid) =>
        Object.values(data.cases).find((c) => c.shipmentId === sid && !['RESOLVED', 'CLOSED'].includes(c.status))?.caseId ?? null;
      if (mode.pythonStaff && /^\/staff\/(shipments|cases)\/[^/]+$/.test(path))
        return { status: 403, body: { message: 'Missing Authentication Token' } };
      if (path === '/staff/summary' && method === 'GET') {
        if (!groups.some((g) => ['logiresolve-operations-leads', 'logiresolve-administrators'].includes(g)))
          return { status: 403, body: { message: 'The operations summary is limited to operations leads and administrators.' } };
        const tally = (xs) => xs.reduce((a, x) => ((a[x] = (a[x] ?? 0) + 1), a), {});
        const cs = Object.values(data.cases);
        const ss = Object.values(data.shipments);
        if (mode.pythonStaff)
          return {
            status: 200,
            body: {
              summary: {
                totalShipments: ss.length,
                totalCases: cs.length,
                openCases: cs.filter((c) => !['RESOLVED', 'CLOSED'].includes(c.status)).length,
                caseStatusCounts: tally(cs.map((c) => c.status ?? 'UNKNOWN')),
              },
            },
          };
        return {
          status: 200,
          body: {
            shipments: ss.length,
            shipmentsByStatus: tally(ss.map((x) => x.status ?? 'UNKNOWN')),
            cases: cs.length,
            openCases: cs.filter((c) => !['RESOLVED', 'CLOSED', 'CANCELLED', 'COMPLETED'].includes(c.status)).length,
            casesByStatus: tally(cs.map((c) => c.status ?? 'UNKNOWN')),
            generatedAt: new Date().toISOString(),
          },
        };
      }
      if (path === '/staff/cases' && method === 'GET')
        return {
          status: 200,
          body: mode.pythonStaff
            ? { items: Object.values(data.cases), count: Object.keys(data.cases).length }
            : { cases: Object.values(data.cases) },
        };
      if ((m = path.match(/^\/staff\/cases\/([^/]+)$/)) && method === 'GET') {
        const c = data.cases[m[1]];
        if (!c) return { status: 404, body: { message: 'Case not found' } };
        const sh = data.shipments[c.shipmentId];
        return {
          status: 200,
          body: {
            case: c,
            audit: [{ caseId: c.caseId, action: c.status, timestamp: c.updatedAt }],
            shipment: sh ? strip(sh) : null,
            events: data.events[c.shipmentId] ?? [],
          },
        };
      }
      if (path === '/staff/shipments' && method === 'GET')
        return {
          status: 200,
          body: (() => {
            const items = Object.values(data.shipments)
              .filter((x) => !x.fail && !x.slowMs)
              .map((x) => ({ ...strip(x), openCaseId: openOf(x.shipmentId) }));
            // The deployed list doesn't carry the shipment's case link: the app must take it from /staff/cases.
            return mode.pythonStaff ? { items: items.map(({ openCaseId: _o, ...x }) => x), count: items.length } : { shipments: items };
          })(),
        };
      if ((m = path.match(/^\/staff\/shipments\/([^/]+)$/)) && method === 'GET') {
        const sh = data.shipments[m[1].toUpperCase()];
        if (!sh) return { status: 404, body: { message: 'Shipment not found' } };
        return {
          status: 200,
          body: {
            shipment: strip(sh),
            events: data.events[sh.shipmentId] ?? [],
            cases: Object.values(data.cases).filter((c) => c.shipmentId === sh.shipmentId),
          },
        };
      }
      if (path === '/staff/shipments' && method === 'POST') {
        if (!groups.includes('logiresolve-administrators'))
          return { status: 403, body: { message: 'Only administrators can create test shipments.' } };
        const id = String(body.shipmentId ?? '').toUpperCase();
        if (!/^AU\d{6}$/.test(id)) return { status: 400, body: { message: 'shipmentId must be AU followed by 6 digits.' } };
        if (data.shipments[id]) return { status: 409, body: { message: `Shipment ${id} already exists.` } };
        data.shipments[id] = {
          ...strip(data.shipments.AU938472),
          shipmentId: id,
          ...Object.fromEntries(
            Object.entries(body).filter(([k]) => ['customerId', 'origin', 'destination', 'serviceLevel', 'status'].includes(k)),
          ),
        };
        data.events[id] = [...(data.events.AU938472 ?? [])];
        return { status: 201, body: { shipmentId: id, created: ['META'] } };
      }
    }
    return { status: 403, body: { message: 'Missing Authentication Token' } };
  }

  const server = createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(body));
    };
    let raw = '';
    for await (const c of req) raw += c;
    const url = new URL(req.url, base);
    try {
      if (url.pathname === '/issuer/.well-known/jwks.json')
        return send(200, { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' }] });
      if (url.pathname === '/__mock/stats') return send(200, stats);
      if (url.pathname === '/__mock/config' && req.method === 'POST') {
        mode = { ...mode, ...JSON.parse(raw || '{}') };
        return send(200, mode);
      }
      if (url.pathname === '/__mock/reset' && req.method === 'POST') {
        resetData();
        resetUsers();
        mode = { pythonStaff: false };
        failedOnce.clear();
        refreshTokens.clear();
        Object.assign(stats, { initiateSrp: 0, refresh: 0, revoked: 0, apiCalls: [] });
        return send(200, { ok: true });
      }
      if (url.pathname === '/cognito/' && req.method === 'POST') {
        const target = String(req.headers['x-amz-target'] ?? '')
          .split('.')
          .pop();
        const r = cognito(target, JSON.parse(raw || '{}'));
        return r.status ? send(r.status, r.body) : send(200, r);
      }
      if (url.pathname.startsWith('/v1/')) {
        const path = url.pathname.slice(3);
        const claims = verifyJwt(req.headers.authorization);
        stats.apiCalls.push(`${req.method} ${path}${claims ? '' : ' (401)'}`);
        if (!claims) return send(401, { message: 'Unauthorized' }, { 'x-amzn-errortype': 'UnauthorizedException' });
        const r = await api(req.method, path, claims, raw ? JSON.parse(raw) : {});
        return send(r.status, r.body);
      }
      send(404, { message: 'Not found' });
    } catch (e) {
      send(500, { message: String(e?.message ?? e) });
    }
  });

  return {
    server,
    stats,
    async start() {
      await new Promise((r) => server.listen(port, '127.0.0.1', r));
      base = `http://127.0.0.1:${server.address().port}`;
      return base;
    },
    get base() {
      return base;
    },
    stop: () => new Promise((r) => server.close(() => r())),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const mock = createMockAws({ port: Number(process.env.PORT ?? 4599) });
  mock.start().then((b) => console.log(`mock AWS listening on ${b}`));
}
