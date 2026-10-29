import type { ReactNode } from 'react';
import { getSession } from '@/lib/auth/session';
import { CustomerShell } from '@/components/navigation/Shells';
import { OpsFrame } from '@/components/navigation/OpsChrome';
import { OpsBodyClass } from '@/components/navigation/Effects';
import { DeniedState } from '@/components/ui/States';
import { ROLES } from '@/lib/domain/roles';
import { publicConfig } from '@/lib/configuration/public';

/** Operations console. Customers (and anyone without a session) never receive the console markup. */
export default async function OpsLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session || session.role === 'customer')
    return (
      <CustomerShell>
        <div className="card" style={{ maxWidth: 600, margin: '40px auto' }}>
          <DeniedState
            body={
              session
                ? 'This area is for LogiResolve staff. Your account isn’t in a staff group.'
                : 'This area is for LogiResolve staff. Sign in with a staff account to continue.'
            }
          />
        </div>
      </CustomerShell>
    );
  return (
    <>
      <OpsBodyClass />
      <OpsFrame>
        {publicConfig.appMode === 'live' && (
          <p className="live-strip" role="note">
            <span className="pill ok">Live AWS data</span>
            <span>
              Signed in as {ROLES[session.role].label} (checked against your Cognito groups). Anything the backend doesn’t record shows “Not
              tracked”.
            </span>
          </p>
        )}
        {children}
      </OpsFrame>
    </>
  );
}
