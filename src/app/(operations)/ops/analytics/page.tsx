import type { Metadata } from 'next';
import { RequirePerm } from '@/lib/auth/guard';
import { AnalyticsView } from '@/components/analytics/AnalyticsView';

export const metadata: Metadata = { title: 'Analytics' };

export default function AnalyticsPage() {
  return (
    <RequirePerm perm="analytics.view">
      <AnalyticsView />
    </RequirePerm>
  );
}
