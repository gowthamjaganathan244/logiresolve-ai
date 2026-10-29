import type { ReactNode } from 'react';
import { CustomerNav } from './CustomerNav';
import { SiteFooter } from './SiteFooter';
import { SkipLink } from './SkipLink';

/** Customer portal shell: sticky glass nav and the centred 1160px column. */
export function CustomerShell({ children }: { children: ReactNode }) {
  return (
    <div className="customer-shell">
      <SkipLink />
      <CustomerNav />
      <main className="c-main view" id="main" tabIndex={-1}>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
