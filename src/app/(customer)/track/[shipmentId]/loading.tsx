import { Skeleton } from '@/components/ui/Skeleton';

export default function Loading() {
  return (
    <div className="track-grid" aria-busy="true">
      <div className="card summary">
        <Skeleton h={26} w="40%" />
        <Skeleton h={40} style={{ marginTop: 26 }} />
      </div>
      <div className="card card-pad">
        <Skeleton h={120} />
      </div>
    </div>
  );
}
