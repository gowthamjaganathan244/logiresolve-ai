import type { Metadata } from 'next';
import { RequirePerm } from '@/lib/auth/guard';
import { OverviewView } from '@/components/ops/OverviewView';

export const metadata: Metadata = { title: 'Operations overview' };

export default function OpsPage() {
  return (
    <RequirePerm perm="ops.view">
      <OverviewView />
    </RequirePerm>
  );
}
