/**
 * Server-side Amazon Cognito sign-in for the existing public web app client.
 *
 * Why not the Cognito managed login page: the user pool currently has no managed login domain
 * (its OIDC metadata only lists the regional cognito-idp endpoints, which don't host a login UI),
 * while the web client does allow USER_SRP_AUTH and REFRESH_TOKEN_AUTH. So the branded /login
 * page posts to this app's server, which runs SRP against the Cognito API. The password is only
 * used to compute the SRP proof here and is never stored, logged or sent to Cognito.
 */
import { createSrpClient } from './srp';
import type { AuthConfig } from './config';

export interface Tokens {
  idToken: string;
  accessToken: string;
  refreshToken: string;
}
export type ChallengeName = 'SOFTWARE_TOKEN_MFA' | 'SMS_MFA' | 'EMAIL_OTP' | 'SELECT_MFA_TYPE' | 'NEW_PASSWORD_REQUIRED' | 'MFA_SETUP';
export interface Pending {
  challenge: ChallengeName;
  session: string;
  username: string;
  /** Masked destination for SMS/email codes, MFA options, or the TOTP setup secret. */
  destination?: string;
  options?: string[];
  secretCode?: string;
}
export type Step = { kind: 'done'; tokens: Tokens } | { kind: 'challenge'; pending: Pending };

export class CognitoError extends Error {
  constructor(
    readonly type: string,
    message: string,
  ) {
    super(message);
    this.name = 'CognitoError';
  }
}

/** User-facing message for a Cognito error. Never reveals whether an account exists. */
export function friendlyAuthError(e: unknown): { status: number; message: string } {
  const t = e instanceof CognitoError ? e.type : '';
  switch (t) {
    case 'NotAuthorizedException':
    case 'UserNotFoundException':
      return { status: 401, message: 'Incorrect email or password, or the code has expired. Try again.' };
    case 'PasswordResetRequiredException':
      return { status: 409, message: 'You need to reset your password before signing in. Use “Forgot password?”.' };
    case 'UserNotConfirmedException':
      return { status: 409, message: 'This account isn’t confirmed yet. Ask an administrator to confirm it.' };
    case 'CodeMismatchException':
    case 'EnableSoftwareTokenMFAException':
      return { status: 400, message: 'That code isn’t right. Check it and try again.' };
    case 'ExpiredCodeException':
      return { status: 400, message: 'That code has expired. Request a new one.' };
    case 'InvalidPasswordException':
      return {
        status: 400,
        message: 'That password doesn’t meet the policy. Use a longer password with upper and lower case letters, numbers and symbols.',
      };
    case 'LimitExceededException':
    case 'TooManyRequestsException':
    case 'TooManyFailedAttemptsException':
      return { status: 429, message: 'Too many attempts. Wait a few minutes and try again.' };
    case 'InvalidParameterException':
      return { status: 400, message: 'Sign-in couldn’t continue with those details.' };
    case 'Unsupported':
      return { status: 400, message: (e as Error).message };
    default:
      return { status: 503, message: 'Sign-in is unavailable right now. Try again shortly.' };
  }
}

async function idp<T>(cfg: AuthConfig, target: string, body: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(cfg.idpEndpoint, {
      method: 'POST',
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
      headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': `AWSCognitoIdentityProviderService.${target}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new CognitoError('NetworkError', 'Cognito could not be reached.');
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok)
    throw new CognitoError(
      String(json.__type ?? 'UnknownError')
        .split('#')
        .pop()!,
      String(json.message ?? ''),
    );
  return json as T;
}

interface AuthResponse {
  ChallengeName?: string;
  Session?: string;
  ChallengeParameters?: Record<string, string>;
  AuthenticationResult?: { IdToken?: string; AccessToken?: string; RefreshToken?: string };
}

const SUPPORTED: ChallengeName[] = ['SOFTWARE_TOKEN_MFA', 'SMS_MFA', 'EMAIL_OTP', 'SELECT_MFA_TYPE', 'NEW_PASSWORD_REQUIRED', 'MFA_SETUP'];

function toStep(r: AuthResponse, username: string, refreshToken?: string): Step {
  const a = r.AuthenticationResult;
  if (a?.IdToken && a.AccessToken) {
    const rt = a.RefreshToken ?? refreshToken;
    if (!rt) throw new CognitoError('Unsupported', 'Sign-in didn’t return a refresh token.');
    return { kind: 'done', tokens: { idToken: a.IdToken, accessToken: a.AccessToken, refreshToken: rt } };
  }
  const name = r.ChallengeName as ChallengeName | undefined;
  if (!name || !SUPPORTED.includes(name) || !r.Session)
    throw new CognitoError(
      'Unsupported',
      name?.startsWith('DEVICE_')
        ? 'This account uses remembered devices, which this app doesn’t support yet.'
        : 'This sign-in step isn’t supported here.',
    );
  const p = r.ChallengeParameters ?? {};
  const parseList = (s?: string) => {
    try {
      return s ? (JSON.parse(s) as string[]) : undefined;
    } catch {
      return undefined;
    }
  };
  return {
    kind: 'challenge',
    pending: {
      challenge: name,
      session: r.Session,
      username: p.USER_ID_FOR_SRP ?? p.USERNAME ?? username,
      destination: p.CODE_DELIVERY_DESTINATION,
      options: parseList(p.MFAS_CAN_CHOOSE) ?? parseList(p.MFAS_CAN_SETUP),
    },
  };
}

export async function signIn(cfg: AuthConfig, email: string, password: string): Promise<Step> {
  const srp = createSrpClient();
  const r1 = await idp<AuthResponse>(cfg, 'InitiateAuth', {
    AuthFlow: 'USER_SRP_AUTH',
    ClientId: cfg.clientId,
    AuthParameters: { USERNAME: email, SRP_A: srp.largeA },
  });
  const p = r1.ChallengeParameters ?? {};
  if (r1.ChallengeName !== 'PASSWORD_VERIFIER' || !p.SRP_B || !p.SALT || !p.SECRET_BLOCK)
    throw new CognitoError('Unsupported', 'This sign-in method isn’t enabled for the app client.');
  const userIdForSrp = p.USER_ID_FOR_SRP ?? p.USERNAME ?? email;
  const r2 = await idp<AuthResponse>(cfg, 'RespondToAuthChallenge', {
    ChallengeName: 'PASSWORD_VERIFIER',
    ClientId: cfg.clientId,
    ...(r1.Session ? { Session: r1.Session } : {}),
    ChallengeResponses: srp.passwordVerifier({
      userPoolId: cfg.userPoolId,
      userIdForSrp,
      password,
      srpB: p.SRP_B,
      salt: p.SALT,
      secretBlock: p.SECRET_BLOCK,
    }),
  });
  return toStep(r2, userIdForSrp);
}

export interface ChallengeAnswer {
  code?: string;
  newPassword?: string;
  mfaChoice?: string;
}

/** Answers the pending challenge. MFA_SETUP is two calls: first returns the TOTP secret, then verifies the code. */
export async function answerChallenge(cfg: AuthConfig, pending: Pending, answer: ChallengeAnswer): Promise<Step> {
  const respond = (responses: Record<string, string>, session = pending.session) =>
    idp<AuthResponse>(cfg, 'RespondToAuthChallenge', {
      ChallengeName: pending.challenge,
      ClientId: cfg.clientId,
      Session: session,
      ChallengeResponses: { USERNAME: pending.username, ...responses },
    }).then((r) => toStep(r, pending.username));
  const code = (answer.code ?? '').replace(/\s/g, '');
  switch (pending.challenge) {
    case 'SOFTWARE_TOKEN_MFA':
      return respond({ SOFTWARE_TOKEN_MFA_CODE: code });
    case 'SMS_MFA':
      return respond({ SMS_MFA_CODE: code });
    case 'EMAIL_OTP':
      return respond({ EMAIL_OTP_CODE: code });
    case 'SELECT_MFA_TYPE':
      return respond({ ANSWER: answer.mfaChoice ?? '' });
    case 'NEW_PASSWORD_REQUIRED':
      return respond({ NEW_PASSWORD: answer.newPassword ?? '' });
    case 'MFA_SETUP': {
      if (!pending.secretCode) {
        const a = await idp<{ SecretCode: string; Session: string }>(cfg, 'AssociateSoftwareToken', { Session: pending.session });
        return { kind: 'challenge', pending: { ...pending, session: a.Session, secretCode: a.SecretCode } };
      }
      const v = await idp<{ Status: string; Session: string }>(cfg, 'VerifySoftwareToken', {
        Session: pending.session,
        UserCode: code,
        FriendlyDeviceName: 'LogiResolve',
      });
      if (v.Status !== 'SUCCESS') throw new CognitoError('CodeMismatchException', '');
      return respond({}, v.Session);
    }
  }
}

export async function refresh(cfg: AuthConfig, refreshToken: string): Promise<Tokens> {
  const r = await idp<AuthResponse>(cfg, 'InitiateAuth', {
    AuthFlow: 'REFRESH_TOKEN_AUTH',
    ClientId: cfg.clientId,
    AuthParameters: { REFRESH_TOKEN: refreshToken },
  });
  const step = toStep(r, '', refreshToken);
  if (step.kind !== 'done') throw new CognitoError('NotAuthorizedException', 'Refresh needs sign-in.');
  return step.tokens;
}

export async function forgotPassword(cfg: AuthConfig, email: string): Promise<string | undefined> {
  const r = await idp<{ CodeDeliveryDetails?: { Destination?: string } }>(cfg, 'ForgotPassword', {
    ClientId: cfg.clientId,
    Username: email,
  });
  return r.CodeDeliveryDetails?.Destination;
}

export async function confirmForgotPassword(cfg: AuthConfig, email: string, code: string, newPassword: string): Promise<void> {
  await idp(cfg, 'ConfirmForgotPassword', {
    ClientId: cfg.clientId,
    Username: email,
    ConfirmationCode: code.replace(/\s/g, ''),
    Password: newPassword,
  });
}

/** Revokes the refresh token and the tokens issued from it. Best effort: sign-out still clears cookies. */
export async function revoke(cfg: AuthConfig, refreshToken: string): Promise<boolean> {
  try {
    await idp(cfg, 'RevokeToken', { ClientId: cfg.clientId, Token: refreshToken });
    return true;
  } catch {
    return false;
  }
}
