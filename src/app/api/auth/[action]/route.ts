import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { publicConfig } from '@/lib/configuration/public';
import { authConfig, safeNext, type AuthConfig } from '@/lib/auth/config';
import {
  CognitoError,
  answerChallenge,
  confirmForgotPassword,
  forgotPassword,
  friendlyAuthError,
  revoke,
  signIn,
  type Pending,
  type Step,
} from '@/lib/auth/cognito';
import { COOKIE_OPTS, clearPending, clearSession, readPending, readSession, writePending, writeSession } from '@/lib/auth/live-session';
import type { CookieWrite } from '@/lib/auth/seal';
import { liveSession, sessionFromClaims } from '@/lib/auth/session';
import { ROLE_GROUP } from '@/lib/aws/identity';
import { ROLES } from '@/lib/domain/roles';
import type { Role } from '@/lib/domain/types';
import { verifyIdToken } from '@/lib/auth/tokens';
import { csrfProblem } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const email = z.string().trim().toLowerCase().email('Enter your email address.').max(254);
const password = z.string().min(1, 'Enter your password.').max(256);
const newPassword = z.string().min(8, 'Use at least 8 characters.').max(256);
const code = z
  .string()
  .trim()
  .regex(/^\d{6,8}$/, 'Enter the 6-digit code.');
const role = z.enum(['customer', 'agent', 'lead', 'admin']);
const bodies = {
  login: z.object({ email, password, next: z.string().max(512).optional(), role: role.optional() }),
  challenge: z.object({ code: code.optional(), newPassword: newPassword.optional(), mfaChoice: z.string().max(40).optional() }),
  forgot: z.object({ email }),
  reset: z.object({ email, code, newPassword }),
  logout: z.object({}),
  role: z.object({ role }),
};
type Action = keyof typeof bodies;

/** Per-IP attempt limiter for this server process (Cognito applies its own limits as well). */
const attempts = new Map<string, number[]>();
const LIMIT = Number(process.env.AUTH_ATTEMPTS_PER_5_MIN) || 10;
function limited(key: string, max = LIMIT, windowMs = 5 * 60_000) {
  const now = Date.now();
  const recent = (attempts.get(key) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  attempts.set(key, recent);
  if (attempts.size > 5000) attempts.clear();
  return recent.length > max;
}

function json(body: Record<string, unknown>, status = 200, writes: CookieWrite[] = [], cfg?: AuthConfig) {
  const res = NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });
  if (cfg) for (const w of writes) res.cookies.set(w.name, w.value, { ...COOKIE_OPTS(cfg), maxAge: w.maxAge });
  return res;
}
const authLog = (event: string, extra: Record<string, unknown> = {}) => {
  if (process.env.NODE_ENV !== 'test') console.info(JSON.stringify({ level: 'info', msg: 'auth', event, ...extra }));
};

function challengeView(p: Pending, mail: string) {
  return {
    name: p.challenge,
    destination: p.destination,
    options: p.options,
    secretCode: p.secretCode,
    otpauthUri: p.secretCode
      ? `otpauth://totp/LogiResolve:${encodeURIComponent(mail)}?secret=${p.secretCode}&issuer=LogiResolve`
      : undefined,
  };
}

const homeFor = (r: Role) => (r === 'customer' ? '/' : '/ops');

async function finish(cfg: AuthConfig, step: Step, mail: string, next: string, requested?: Role) {
  if (step.kind === 'challenge') {
    let pending = step.pending;
    // TOTP setup needs a secret before the user can enter a code: fetch it now.
    if (pending.challenge === 'MFA_SETUP' && !pending.secretCode && (!pending.options || pending.options.includes('SOFTWARE_TOKEN_MFA'))) {
      const s = await answerChallenge(cfg, pending, {});
      if (s.kind === 'challenge') pending = s.pending;
    }
    authLog('challenge', { challenge: pending.challenge });
    return json(
      { ok: true, step: 'challenge', challenge: challengeView(pending, mail) },
      200,
      writePending(cfg, { ...pending, email: mail, next, role: requested }),
      cfg,
    );
  }
  let claims;
  try {
    claims = await verifyIdToken(cfg, step.tokens.idToken);
  } catch {
    authLog('token-verify-failed');
    return json({ ok: false, message: 'Sign-in worked, but the app couldn’t verify the token. Check the Cognito settings.' }, 503);
  }
  const session = sessionFromClaims(claims, step.tokens.idToken, requested);
  // The chosen role is a request, not a grant: refuse it unless the verified token's groups include it.
  if (requested && session.role !== requested) {
    await revoke(cfg, step.tokens.refreshToken);
    authLog('role-refused', { requested });
    const can = (session.allowedRoles ?? []).map((r) => ROLES[r].label).join(', ');
    return json(
      {
        ok: false,
        message: `This account isn’t in the ${ROLE_GROUP[requested]} group, so it can’t sign in as ${ROLES[requested].label}. It can sign in as: ${can}.`,
      },
      403,
      clearPending(),
      cfg,
    );
  }
  authLog('signed-in', { role: session.role, roles: session.allowedRoles?.length ?? 0 });
  // `roles` lists only what the verified groups grant; the page offers a choice when there's more than one.
  return json(
    {
      ok: true,
      step: 'done',
      next: safeNext(next, homeFor(session.role)),
      role: session.role,
      roles: session.allowedRoles ?? [session.role],
    },
    200,
    [...writeSession(cfg, step.tokens, undefined, session.role), ...clearPending()],
    cfg,
  );
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  if (publicConfig.appMode !== 'live' || !(action in bodies)) return json({ ok: false, message: 'Not found.' }, 404);
  const csrf = csrfProblem(req);
  if (csrf) return json({ ok: false, message: csrf }, 403);
  const cfg = authConfig();
  if (!cfg)
    return json({ ok: false, message: 'Sign-in isn’t configured on this server (Cognito settings or SESSION_SECRET missing).' }, 503);
  const parsed = bodies[action as Action].safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return json({ ok: false, message: first?.message ?? 'Check the form and try again.', field: first?.path.join('.') }, 400);
  }
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  if (action !== 'logout' && limited(`${action}:${ip}`))
    return json({ ok: false, message: 'Too many attempts. Wait a few minutes and try again.' }, 429);
  const get = (n: string) => req.cookies.get(n)?.value;

  try {
    switch (action as Action) {
      case 'login': {
        const b = parsed.data as z.infer<typeof bodies.login>;
        if (limited(`login-user:${b.email}`, Math.max(8, LIMIT - 2)))
          return json({ ok: false, message: 'Too many attempts. Wait a few minutes and try again.' }, 429);
        return await finish(cfg, await signIn(cfg, b.email, b.password), b.email, b.next ?? '', b.role);
      }
      case 'challenge': {
        const pending = readPending(cfg, get);
        if (!pending) return json({ ok: false, message: 'Your sign-in timed out. Start again.', restart: true }, 401, clearPending(), cfg);
        const b = parsed.data as z.infer<typeof bodies.challenge>;
        return await finish(cfg, await answerChallenge(cfg, pending, b), pending.email, pending.next, pending.role);
      }
      case 'forgot': {
        const b = parsed.data as z.infer<typeof bodies.forgot>;
        try {
          await forgotPassword(cfg, b.email);
        } catch (e) {
          // Don't reveal whether the account exists, but never claim delivery during a service outage.
          const failure = friendlyAuthError(e);
          if (failure.status === 429 || failure.status === 503) throw e;
        }
        authLog('forgot-requested');
        return json({ ok: true, step: 'code-sent', message: 'If that email has an account eligible for recovery, a reset code will be sent.' });
      }
      case 'reset': {
        const b = parsed.data as z.infer<typeof bodies.reset>;
        await confirmForgotPassword(cfg, b.email, b.code, b.newPassword);
        authLog('password-reset');
        return json({ ok: true, step: 'reset-done', message: 'Password changed. Sign in with your new password.' });
      }
      case 'role': {
        const b = parsed.data as z.infer<typeof bodies.role>;
        const stored = readSession(cfg, get);
        const current = await liveSession(get);
        if (!stored || !current) return json({ ok: false, message: 'Sign in to continue.' }, 401);
        if (!(current.allowedRoles ?? []).includes(b.role))
          return json({ ok: false, message: `Your account isn’t in the ${ROLE_GROUP[b.role]} group.` }, 403);
        authLog('role-switched', { role: b.role });
        return json(
          { ok: true, step: 'role', role: b.role, next: homeFor(b.role) },
          200,
          writeSession(
            cfg,
            { idToken: stored.idToken, accessToken: stored.accessToken, refreshToken: stored.refreshToken },
            stored.absExp,
            b.role,
          ),
          cfg,
        );
      }
      case 'logout': {
        const s = readSession(cfg, get);
        const revoked = s ? await revoke(cfg, s.refreshToken) : false;
        authLog('signed-out', { revoked });
        return json({ ok: true, step: 'signed-out', next: '/login?reason=signed-out' }, 200, [...clearSession(), ...clearPending()], cfg);
      }
    }
  } catch (e) {
    const f = friendlyAuthError(e);
    authLog('failed', { action, type: e instanceof CognitoError ? e.type : 'Error' });
    const restart = action === 'challenge' && e instanceof CognitoError && e.type === 'NotAuthorizedException';
    return json({ ok: false, message: f.message, ...(restart ? { restart: true } : {}) }, f.status, restart ? clearPending() : [], cfg);
  }
  return json({ ok: false, message: 'Not found.' }, 404);
}
