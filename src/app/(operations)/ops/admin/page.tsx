import type { Metadata } from 'next';
import { RequirePerm } from '@/lib/auth/guard';
import { AdminView } from '@/components/admin/AdminView';
import { LiveAdminView } from '@/components/admin/LiveAdminView';
import { ENDPOINT_NAMES } from '@/lib/api/endpoints';
import { authConfig } from '@/lib/auth/config';
import { publicConfig } from '@/lib/configuration/public';
import { serverConfig } from '@/lib/configuration/server';
import { AWS_ROUTES, isLiveEndpoint } from '@/lib/server/live/live-backend';

export const metadata: Metadata = { title: 'Admin' };

export default function AdminPage() {
  if (publicConfig.appMode !== 'live')
    return (
      <RequirePerm perm="admin.view">
        <AdminView />
      </RequirePerm>
    );
  const cfg = authConfig();
  const base = serverConfig().LOGIRESOLVE_API_BASE_URL;
  return (
    <RequirePerm perm="admin.view">
      <LiveAdminView
        region={cfg?.region ?? 'Not configured'}
        userPoolId={cfg?.userPoolId ?? 'Not configured'}
        apiHost={base ? new URL(base).host + new URL(base).pathname.replace(/\/$/, '') : 'Not configured'}
        endpoints={ENDPOINT_NAMES.map((n): [string, string | null] => [n, isLiveEndpoint(n) ? AWS_ROUTES[n] : null])}
      />
    </RequirePerm>
  );
}
