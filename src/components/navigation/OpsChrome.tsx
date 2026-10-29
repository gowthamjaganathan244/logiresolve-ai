'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useApiQuery } from '@/hooks/useApi';
import { ROLES, permForPath, type Permission } from '@/lib/domain/roles';
import { BrandMark, Icon, type IconName } from '@/components/ui/Icon';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { DemoClock } from '@/components/ui/LiveTime';
import { isDemoMode } from '@/lib/configuration/public';
import { useSession } from '@/providers/SessionProvider';
import { ProfileMenu } from './ProfileMenu';
import { SiteFooter } from './SiteFooter';
import { SkipLink } from './SkipLink';
import { useUi } from '@/stores/ui-store';

type CountKey = 'queuedContacts' | 'openCases' | 'alerts';
const NAV: [string, IconName, string, Permission, CountKey?][] = [
  ['/ops', 'grid', 'Overview', 'ops.view'],
  ['/ops/agent', 'headset', 'Agent workspace', 'contacts.handle', 'queuedContacts'],
  ['/ops/cases', 'list', 'Cases', 'cases.view', 'openCases'],
  ['/ops/monitor', 'activity', 'Monitoring', 'monitor.view', 'alerts'],
  ['/ops/analytics', 'chart', 'Analytics', 'analytics.view'],
  ['/ops/admin', 'sliders', 'Admin', 'admin.view'],
];

const TITLES: [RegExp, string, string][] = [
  [/^\/ops$/, 'Overview', 'Exceptions across all depots'],
  [/^\/ops\/agent$/, 'Agent workspace', isDemoMode() ? 'Amazon Connect calls and chats (simulated)' : 'Open cases and shipment lookup'],
  [/^\/ops\/monitor$/, 'Shipment monitoring', isDemoMode() ? 'Scan gaps, SLA risk and carrier status' : 'Scan gaps and exceptions'],
  [/^\/ops\/cases$/, 'Cases', 'Search, filter and triage'],
  [/^\/ops\/cases\/[^/]+$/, 'Case', ''],
  [/^\/ops\/analytics$/, 'Analytics', 'Operational trends'],
  [/^\/ops\/admin$/, 'Admin', 'Integrations and access'],
];

function OpsSidebar() {
  const path = usePathname();
  const { role, user, can } = useSession();
  const drawer = useUi((s) => s.drawer);
  const set = useUi((s) => s.set);
  // Live: the counts come from the operations summary, which only leads and administrators may read.
  const metrics = useApiQuery('getMetrics', {}, { enabled: can(isDemoMode() ? 'ops.view' : 'ops.summary'), refetchInterval: 30_000 });
  const active = path.startsWith('/ops/cases') ? '/ops/cases' : path;
  return (
    <aside className={`rail${drawer ? ' open' : ''}`} id="rail" aria-label="Operations">
      <Link className="wordmark" href="/ops">
        <BrandMark />
        <span>
          LogiResolve<b> Ops</b>
        </span>
      </Link>
      <div className="rail-sec">Workspace</div>
      {NAV.filter(([, , , perm]) => can(perm)).map(([href, icon, label, , k]) => {
        const n = k && metrics.data ? metrics.data[k] : 0;
        return (
          <Link
            key={href}
            className="rail-link"
            href={href}
            aria-current={active === href ? 'page' : undefined}
            onClick={() => set({ drawer: false })}
          >
            <Icon name={icon} />
            <span>{label}</span>
            {k ? (
              <span
                className="count"
                hidden={!n}
                aria-label={n ? `${n} ${k === 'alerts' ? 'alerts' : k === 'openCases' ? 'open' : 'waiting'}` : undefined}
              >
                {n || ''}
              </span>
            ) : null}
          </Link>
        );
      })}
      <div className="rail-sec">Customer view</div>
      <Link className="rail-link" href="/track/AU938472" onClick={() => set({ drawer: false })}>
        <Icon name="box" />
        <span>Tracking page</span>
      </Link>
      <Link className="rail-link" href="/support" onClick={() => set({ drawer: false })}>
        <Icon name="chat" />
        <span>Support hub</span>
      </Link>
      {isDemoMode() ? (
        <button className="rail-foot" type="button" onClick={() => set({ demoMenu: !useUi.getState().demoMenu })}>
          <span className="avatar" aria-hidden="true">
            {user.initials}
          </span>
          <span style={{ minWidth: 0, textAlign: 'left' }}>
            <span style={{ display: 'block', color: '#fff', fontWeight: 500 }}>{user.name}</span>
            <span style={{ display: 'block' }}>{ROLES[role].label}</span>
            <span className="sr">, switch demo role</span>
          </span>
        </button>
      ) : (
        <div className="rail-foot">
          <span className="avatar" aria-hidden="true">
            {user.initials}
          </span>
          <span style={{ minWidth: 0, textAlign: 'left' }}>
            <span style={{ display: 'block', color: '#fff', fontWeight: 500 }}>{user.name}</span>
            <span style={{ display: 'block' }}>{ROLES[role].label} · Cognito</span>
          </span>
        </div>
      )}
      <SiteFooter className="rail-credit" />
    </aside>
  );
}

function OpsTopBar() {
  const path = usePathname();
  const { can } = useSession();
  const drawer = useUi((s) => s.drawer);
  const set = useUi((s) => s.set);
  const hit = TITLES.find(([re]) => re.test(path));
  const denied = !can(permForPath(path));
  const title = denied ? 'Restricted' : (hit?.[1] ?? 'Operations');
  const caseId = /^\/ops\/cases\/([^/]+)$/.exec(path)?.[1];
  const sub = denied ? '' : caseId ? <span className="mono">{decodeURIComponent(caseId)}</span> : hit?.[2];
  return (
    <header className="o-top">
      <button
        className="btn btn-ghost btn-sm menu-btn"
        type="button"
        aria-label="Open navigation"
        aria-expanded={drawer}
        aria-controls="rail"
        onClick={() => set({ drawer: true })}
      >
        <Icon name="menu" />
      </button>
      <div style={{ minWidth: 0 }}>
        <h1>{title}</h1>
      </div>
      <span className="sub">{sub}</span>
      <DemoClock />
      <ThemeToggle />
      {!isDemoMode() && <ProfileMenu />}
    </header>
  );
}

export function OpsFrame({ children }: { children: ReactNode }) {
  const drawer = useUi((s) => s.drawer);
  const set = useUi((s) => s.set);
  const path = usePathname();
  useEffect(() => {
    set({ drawer: false });
  }, [path, set]);
  useEffect(() => {
    if (!drawer) return;
    document.querySelector<HTMLElement>('#rail .rail-link')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && set({ drawer: false });
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawer, set]);
  return (
    <>
      <SkipLink />
      <div className="ops">
        <OpsSidebar />
        {drawer && <div className="scrim" style={{ zIndex: 64 }} onClick={() => set({ drawer: false })} aria-hidden="true" />}
        <div style={{ minWidth: 0 }}>
          <OpsTopBar />
          <main className="o-main view" id="main" tabIndex={-1}>
            {children}
          </main>
        </div>
      </div>
    </>
  );
}
