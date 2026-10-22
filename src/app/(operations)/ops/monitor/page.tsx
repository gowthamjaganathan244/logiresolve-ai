import type { Metadata } from 'next';
import { RequirePerm } from '@/lib/auth/guard';
import { MonitorView } from '@/components/monitoring/MonitorView';

export const metadata: Metadata = { title: 'Shipment monitoring' };

export default function MonitorPage() {
  return (
    <RequirePerm perm="monitor.view">
      <MonitorView />
    </RequirePerm>
  );
}
