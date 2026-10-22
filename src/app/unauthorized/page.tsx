import type { Metadata } from 'next';
import { CustomerShell } from '@/components/navigation/Shells';
import { DeniedState } from '@/components/ui/States';

export const metadata: Metadata = { title: 'Access restricted' };

/** Landing page for sign-in redirects in live mode (Cognito callback failures, expired sessions). */
export default function UnauthorizedPage() {
  return (
    <CustomerShell>
      <div className="card" style={{ maxWidth: 600, margin: '40px auto' }}>
        <DeniedState body="You need to sign in with an account that can open this page." />
      </div>
    </CustomerShell>
  );
}
