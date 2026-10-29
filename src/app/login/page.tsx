import type { Metadata } from 'next';
import Link from 'next/link';
import { BrandMark } from '@/components/ui/Icon';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { LoginForm } from '@/components/auth/LoginForm';
import { SiteFooter } from '@/components/navigation/SiteFooter';
import { RoleGrid } from '@/components/navigation/SignInModal';
import { authConfig, safeNext } from '@/lib/auth/config';
import { publicConfig } from '@/lib/configuration/public';

export const metadata: Metadata = { title: 'Sign in' };
export const dynamic = 'force-dynamic';

const REASONS: Record<string, { tone: 'info' | 'warn' | 'ok' | 'bad'; text: string }> = {
  expired: { tone: 'warn', text: 'Your session ended. Sign in again to continue.' },
  'signed-out': { tone: 'ok', text: 'You’ve signed out.' },
  'not-configured': { tone: 'bad', text: 'Sign-in isn’t configured on this server yet.' },
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : undefined);
  const next = safeNext(one('next'), '');
  const reason = one('reason');
  return (
    <main className="auth" id="main">
      <aside className="auth-brand" aria-label="LogiResolve AI">
        <Link className="wordmark auth-mark" href="/login">
          <BrandMark />
          <span>
            LogiResolve<b> AI</b>
          </span>
        </Link>
        <div className="auth-copy">
          <h2>Every parcel exception, resolved from verified data.</h2>
          <p>Tracking, cases and an AI assistant on AWS, for customers and the teams who help them.</p>
        </div>
        <AuthVisual />
        <p className="auth-foot">Amazon Cognito sign-in · data from API Gateway, Lambda and DynamoDB</p>
      </aside>
      <div className="auth-main">
        <div className="auth-tools">
          <ThemeToggle />
        </div>
        {publicConfig.appMode === 'demo' ? (
          <section className="login-card glass rise" aria-labelledby="login-h">
            <div className="eyebrow">Demonstration mode</div>
            <h1 id="login-h" className="login-title">
              Choose a role
            </h1>
            <p className="muted login-sub">
              Demo mode has no sign-in. Pick a role to see what each person can do. Live mode signs in with Amazon Cognito.
            </p>
            <div style={{ marginTop: 14 }}>
              <RoleGrid />
            </div>
          </section>
        ) : (
          <LoginForm next={next} notice={!authConfig() ? REASONS['not-configured'] : reason ? REASONS[reason] : undefined} />
        )}
        <SiteFooter className="auth-footer" />
      </div>
    </main>
  );
}

/** Decorative route line: scan, exception, resolved. aria-hidden; no data. */
function AuthVisual() {
  return (
    <svg className="auth-visual" viewBox="0 0 420 150" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="auth-route" x1="0" x2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity=".25" />
          <stop offset=".55" stopColor="#FF791F" />
          <stop offset="1" stopColor="#FFAD70" />
        </linearGradient>
      </defs>
      <path
        d="M20 112 C 110 112, 120 40, 210 40 S 320 100, 400 60"
        fill="none"
        stroke="url(#auth-route)"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {[
        [20, 112, 'Scanned'],
        [210, 40, 'Exception found'],
        [400, 60, 'Resolved'],
      ].map(([x, y, t], i) => (
        <g key={t as string} transform={`translate(${x} ${y})`}>
          <circle r={i === 1 ? 7 : 5} className={i === 0 ? 'av-dot' : 'av-dot on'} />
          {i === 1 && <circle r="16" className="av-halo" />}
          <text y={i === 1 ? -18 : 24} textAnchor={i === 2 ? 'end' : i === 0 ? 'start' : 'middle'} className="av-label">
            {t as string}
          </text>
        </g>
      ))}
    </svg>
  );
}
