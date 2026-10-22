import 'server-only';
import type { ReactNode } from 'react';
import { getSession } from './session';
import { PERM_LABEL, ROLES, hasPerm, type Permission } from '@/lib/domain/roles';
import { DeniedState } from '@/components/ui/States';

/**
 * Server-side route protection. The page's content is only rendered when the session has the
 * permission; otherwise the denied state is rendered instead (the API enforces the same rules).
 */
export async function RequirePerm({ perm, children }: { perm: Permission; children: ReactNode }) {
  const session = await getSession();
  if (!session)
    return (
      <div className="card">
        <DeniedState body="Sign in with a staff account to continue." roles={false} />
      </div>
    );
  if (!hasPerm(session.role, perm))
    return (
      <div className="card">
        <DeniedState body={`${ROLES[session.role].label}s can’t ${PERM_LABEL[perm]}. Ask an admin if you need access.`} />
      </div>
    );
  return <>{children}</>;
}
