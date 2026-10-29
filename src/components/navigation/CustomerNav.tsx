'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { BrandMark } from '@/components/ui/Icon';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { isDemoMode } from '@/lib/configuration/public';
import { useSession } from '@/providers/SessionProvider';
import { ProfileMenu } from './ProfileMenu';
import { SignInModal } from './SignInModal';

export function CustomerNav() {
  const path = usePathname();
  const { role, user, authenticated } = useSession();
  const [signin, setSignin] = useState(false);
  const L = (href: string, label: string, extra = '') => (
    <Link className={`c-link ${extra}`.trim()} href={href} aria-current={path === href ? 'page' : undefined}>
      {label}
    </Link>
  );
  return (
    <header className="c-nav">
      <nav className="c-nav-in" aria-label="Main">
        <Link className="wordmark" href="/" aria-label="LogiResolve AI home">
          <BrandMark />
          <span>
            LogiResolve<b> AI</b>
          </span>
        </Link>
        <div className="c-links">
          {L('/', 'Track')}
          {L('/support', 'Help')}
          {role !== 'customer' && (isDemoMode() || authenticated) && L('/ops', 'Ops console', 'hide-sm')}
          <ThemeToggle />
          {isDemoMode() ? (
            <button className="btn btn-sm" type="button" style={{ marginLeft: 6 }} onClick={() => setSignin(true)}>
              {role === 'customer' ? user.name.split(' ')[0] : 'Sign in'}
            </button>
          ) : authenticated ? (
            <ProfileMenu />
          ) : (
            <Link
              className="btn btn-sm"
              href={path.startsWith('/login') ? '/login' : `/login?next=${encodeURIComponent(path)}`}
              style={{ marginLeft: 6 }}
            >
              Sign in
            </Link>
          )}
        </div>
      </nav>
      {signin && <SignInModal onClose={() => setSignin(false)} />}
    </header>
  );
}
