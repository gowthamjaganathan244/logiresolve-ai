import type { Metadata } from 'next';
import { RequirePerm } from '@/lib/auth/guard';
import { AdminView } from '@/components/admin/AdminView';

export const metadata: Metadata = { title: 'Admin' };

export default function AdminPage() {
  return (
    <RequirePerm perm="admin.view">
      <AdminView />
    </RequirePerm>
  );
}
