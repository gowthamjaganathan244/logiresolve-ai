'use client';
/**
 * Branded sign-in for the existing Cognito user pool. Every step posts to this app's server
 * (/api/auth/*), which talks to Cognito; the browser never receives tokens. Steps: sign in, MFA code
 * (authenticator app, SMS or email), choose MFA, set up an authenticator app, set a new password,
 * forgot password and reset.
 */
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Notice } from '@/components/ui/Notice';
import { ROLES } from '@/lib/domain/roles';
import type { Role } from '@/lib/domain/types';
import { announceSessionChange } from '@/lib/auth/session-events';

const ROLE_HINT: Record<Role, string> = {
  customer: 'Track your parcels and get help',
  agent: 'Cases, shipments and support tools',
  lead: 'Operations overview, monitoring and analytics',
  admin: 'Administration, access and integrations',
};
const ROLE_ICON: Record<Role, 'box' | 'headset' | 'activity' | 'sliders'> = {
  customer: 'box',
  agent: 'headset',
  lead: 'activity',
  admin: 'sliders',
};

type Challenge = { name: string; destination?: string; options?: string[]; secretCode?: string; otpauthUri?: string };
type View =
  | { step: 'signin' }
  | { step: 'challenge'; challenge: Challenge }
  | { step: 'forgot' }
  | { step: 'reset'; email: string }
  | { step: 'choose'; roles: Role[]; next: string };
interface AuthReply {
  ok: boolean;
  step?: string;
  next?: string;
  message?: string;
  challenge?: Challenge;
  restart?: boolean;
  role?: Role;
  roles?: Role[];
}

async function post(action: string, body: Record<string, unknown>): Promise<AuthReply> {
  try {
    const res = await fetch(`/api/auth/${action}`, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json', 'x-requested-with': 'logiresolve' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    return ((await res.json().catch(() => null)) as AuthReply | null) ?? { ok: false, message: `Sign-in failed (${res.status}).` };
  } catch {
    return { ok: false, message: 'Couldn’t reach the server. Check your connection and try again.' };
  }
}

const MFA_LABEL: Record<string, string> = { SOFTWARE_TOKEN_MFA: 'Authenticator app', SMS_MFA: 'Text message', EMAIL_OTP: 'Email' };

function Field({ id, label, children, hint }: { id: string; label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && (
        <p className="faint" style={{ fontSize: 12, marginTop: 4 }}>
          {hint}
        </p>
      )}
    </div>
  );
}

export function LoginForm({ next, notice }: { next: string; notice?: { tone: 'info' | 'warn' | 'ok' | 'bad'; text: string } }) {
  const [view, setView] = useState<View>({ step: 'signin' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [showPw, setShowPw] = useState(false);
  const errRef = useRef<HTMLDivElement>(null);

  const run = async (action: string, body: Record<string, unknown>, onOk: (r: AuthReply) => void) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    const r = await post(action, body);
    setBusy(false);
    if (!r.ok) {
      setError(r.message ?? 'Something went wrong.');
      if (r.restart) setView({ step: 'signin' });
      requestAnimationFrame(() => errRef.current?.focus());
      return;
    }
    onOk(r);
  };
  const after = (r: AuthReply) => {
    if (r.step === 'done') announceSessionChange();
    // Several verified roles and no page to return to: let the person choose where to start.
    if (r.step === 'done' && (r.roles?.length ?? 0) > 1 && !next) setView({ step: 'choose', roles: r.roles!, next: r.next ?? '/' });
    else if (r.step === 'done') window.location.assign(r.next ?? '/');
    else if (r.step === 'challenge' && r.challenge) setView({ step: 'challenge', challenge: r.challenge });
  };
  const val = (e: FormEvent, name: string) => String(new FormData(e.currentTarget as HTMLFormElement).get(name) ?? '');

  const signIn = (e: FormEvent) => {
    e.preventDefault();
    const em = val(e, 'email').trim();
    setEmail(em);
    void run('login', { email: em, password: val(e, 'password'), next }, after);
  };
  const challenge = (e: FormEvent, c: Challenge) => {
    e.preventDefault();
    const body: Record<string, unknown> =
      c.name === 'NEW_PASSWORD_REQUIRED'
        ? { newPassword: val(e, 'newPassword') }
        : c.name === 'SELECT_MFA_TYPE'
          ? { mfaChoice: val(e, 'mfaChoice') }
          : { code: val(e, 'code') };
    if (c.name === 'NEW_PASSWORD_REQUIRED' && val(e, 'newPassword') !== val(e, 'confirm')) return setError('The passwords don’t match.');
    void run('challenge', body, after);
  };
  const forgot = (e: FormEvent) => {
    e.preventDefault();
    const em = val(e, 'email').trim();
    setEmail(em);
    void run('forgot', { email: em }, (r) => {
      setView({ step: 'reset', email: em });
      setInfo(r.message ?? null);
    });
  };
  const reset = (e: FormEvent, em: string) => {
    e.preventDefault();
    if (val(e, 'newPassword') !== val(e, 'confirm')) return setError('The passwords don’t match.');
    void run('reset', { email: em, code: val(e, 'code'), newPassword: val(e, 'newPassword') }, (r) => {
      setView({ step: 'signin' });
      setInfo(r.message ?? 'Password changed.');
    });
  };

  const choose = (r: Role, current: View & { step: 'choose' }) =>
    void run('role', { role: r }, (res) => {
      announceSessionChange();
      window.location.assign(res.next ?? current.next);
    });

  const title =
    view.step === 'choose'
      ? 'Continue as'
      : view.step === 'signin'
        ? 'Sign in'
        : view.step === 'forgot'
          ? 'Reset your password'
          : view.step === 'reset'
            ? 'Enter the reset code'
            : view.challenge.name === 'NEW_PASSWORD_REQUIRED'
              ? 'Choose a new password'
              : view.challenge.name === 'MFA_SETUP'
                ? 'Set up two-step verification'
                : 'Two-step verification';
  const submitLabel = busy ? 'Please wait…' : undefined;

  return (
    <section className="login-card glass rise" aria-labelledby="login-h">
      <h1 id="login-h" className="login-title">
        {title}
      </h1>
      {view.step === 'signin' && <p className="muted login-sub">Use your LogiResolve account. We’ll take you to the right workspace.</p>}
      <div className="stack" style={{ gap: 10, marginTop: 14 }}>
        {notice && !error && !info && view.step === 'signin' && (
          <Notice tone={notice.tone} icon={notice.tone === 'ok' ? 'check' : 'info'}>
            <span>{notice.text}</span>
          </Notice>
        )}
        {info && (
          <Notice tone="ok" icon="check" role="status">
            <span>{info}</span>
          </Notice>
        )}
        {error && (
          <div ref={errRef} tabIndex={-1} className="notice bad" role="alert">
            <Icon name="alert" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {view.step === 'signin' && (
        <form className="login-form" onSubmit={signIn} noValidate={false}>
          <Field id="li-email" label="Email">
            <input
              className="input"
              id="li-email"
              name="email"
              type="email"
              autoComplete="username"
              required
              maxLength={254}
              defaultValue={email}
            />
          </Field>
          <Field id="li-pass" label="Password">
            <div className="pw-wrap">
              <input
                className="input"
                id="li-pass"
                name="password"
                type={showPw ? 'text' : 'password'}
                autoComplete="current-password"
                required
                maxLength={256}
              />
              <button
                className="pw-toggle"
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-pressed={showPw}
                aria-controls="li-pass"
                aria-label={showPw ? 'Hide password' : 'Show password'}
              >
                <Icon name="eye" />
              </button>
            </div>
          </Field>
          <button className="btn btn-primary btn-lg" type="submit" disabled={busy} aria-busy={busy}>
            <Icon name="lock" />
            {submitLabel ?? 'Sign in'}
          </button>
          <button className="link" type="button" onClick={() => (setError(null), setInfo(null), setView({ step: 'forgot' }))}>
            Forgot password?
          </button>
        </form>
      )}

      {view.step === 'choose' && (
        <div className="login-form" role="group" aria-label="Your roles">
          <p className="muted">Your account has more than one role. You can switch at any time from the account menu.</p>
          {view.roles.map((r) => (
            <button key={r} type="button" className="role-choice" disabled={busy} onClick={() => choose(r, view)}>
              <span className="role-choice-ico" aria-hidden="true">
                <Icon name={ROLE_ICON[r]} />
              </span>
              <span>
                <b>{ROLES[r].label}</b>
                <span className="muted">{ROLE_HINT[r]}</span>
              </span>
              <Icon name="arrowR" />
            </button>
          ))}
        </div>
      )}

      {view.step === 'challenge' && (
        <form className="login-form" onSubmit={(e) => challenge(e, view.challenge)}>
          {view.challenge.name === 'NEW_PASSWORD_REQUIRED' && (
            <>
              <p className="muted">Your administrator set a temporary password. Choose your own to continue.</p>
              <Field id="li-np" label="New password">
                <input
                  className="input"
                  id="li-np"
                  name="newPassword"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={256}
                />
              </Field>
              <Field id="li-np2" label="Confirm new password">
                <input
                  className="input"
                  id="li-np2"
                  name="confirm"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={256}
                />
              </Field>
            </>
          )}
          {view.challenge.name === 'SELECT_MFA_TYPE' && (
            <fieldset className="opt-row">
              <legend className="muted" style={{ marginBottom: 6 }}>
                How do you want to get your code?
              </legend>
              {(view.challenge.options ?? []).map((o, i) => (
                <label key={o} className="opt">
                  <input type="radio" name="mfaChoice" value={o} defaultChecked={i === 0} />
                  <span>{MFA_LABEL[o] ?? o}</span>
                </label>
              ))}
            </fieldset>
          )}
          {view.challenge.name === 'MFA_SETUP' && (
            <div className="stack" style={{ gap: 8 }}>
              <p className="muted">
                Your account needs two-step verification. Add this key to an authenticator app (for example Google Authenticator or
                1Password), then enter the 6-digit code it shows.
              </p>
              {view.challenge.secretCode ? (
                <>
                  <code className="mono secret-code" aria-label="Authenticator setup key">
                    {view.challenge.secretCode}
                  </code>
                  {view.challenge.otpauthUri && (
                    <a className="link" href={view.challenge.otpauthUri}>
                      Open in an authenticator app on this device
                    </a>
                  )}
                </>
              ) : (
                <Notice tone="warn">
                  <span>This account must set up an MFA method this app doesn’t support. Ask an administrator.</span>
                </Notice>
              )}
            </div>
          )}
          {['SOFTWARE_TOKEN_MFA', 'SMS_MFA', 'EMAIL_OTP', 'MFA_SETUP'].includes(view.challenge.name) && (
            <Field
              id="li-code"
              label={
                view.challenge.name === 'SOFTWARE_TOKEN_MFA' || view.challenge.name === 'MFA_SETUP'
                  ? 'Code from your authenticator app'
                  : 'Verification code'
              }
              hint={view.challenge.destination ? `We sent a code to ${view.challenge.destination}.` : undefined}
            >
              <input
                className="input mono"
                id="li-code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6,8}"
                required
                maxLength={8}
                autoFocus
              />
            </Field>
          )}
          <button className="btn btn-primary btn-lg" type="submit" disabled={busy} aria-busy={busy}>
            <Icon name="check" />
            {submitLabel ?? (view.challenge.name === 'SELECT_MFA_TYPE' ? 'Continue' : 'Verify and sign in')}
          </button>
          <button className="link" type="button" onClick={() => (setError(null), setView({ step: 'signin' }))}>
            Start again
          </button>
        </form>
      )}

      {view.step === 'forgot' && (
        <form className="login-form" onSubmit={forgot}>
          <p className="muted">Enter your email and we’ll send a code to reset your password.</p>
          <Field id="li-femail" label="Email">
            <input
              className="input"
              id="li-femail"
              name="email"
              type="email"
              autoComplete="username"
              required
              maxLength={254}
              defaultValue={email}
            />
          </Field>
          <button className="btn btn-primary btn-lg" type="submit" disabled={busy} aria-busy={busy}>
            <Icon name="send" />
            {submitLabel ?? 'Send reset code'}
          </button>
          <button className="link" type="button" onClick={() => (setError(null), setView({ step: 'signin' }))}>
            Back to sign in
          </button>
        </form>
      )}

      {view.step === 'reset' && (
        <form className="login-form" onSubmit={(e) => reset(e, view.email)}>
          <Field id="li-rcode" label="Reset code">
            <input
              className="input mono"
              id="li-rcode"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              maxLength={8}
            />
          </Field>
          <Field id="li-rnp" label="New password">
            <input
              className="input"
              id="li-rnp"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={256}
            />
          </Field>
          <Field id="li-rnp2" label="Confirm new password">
            <input
              className="input"
              id="li-rnp2"
              name="confirm"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={256}
            />
          </Field>
          <button className="btn btn-primary btn-lg" type="submit" disabled={busy} aria-busy={busy}>
            <Icon name="check" />
            {submitLabel ?? 'Change password'}
          </button>
          <button className="link" type="button" onClick={() => (setError(null), setView({ step: 'signin' }))}>
            Back to sign in
          </button>
        </form>
      )}

      <p className="faint" style={{ fontSize: 12, marginTop: 16 }}>
        Accounts are created by LogiResolve administrators; there’s no public sign-up. Your password is checked with Amazon Cognito using
        SRP and is never stored by this app.
      </p>
    </section>
  );
}
