import { MetricSkeletons } from '@/components/ui/MetricCard';

export default function Loading() {
  return (
    <div aria-busy="true">
      <MetricSkeletons />
    </div>
  );
}
