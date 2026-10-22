'use client';
import { ErrorState } from '@/components/ui/States';

export default function OpsError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card">
      <ErrorState title="Couldn’t show this screen" body="Something went wrong while rendering. Nothing was changed." onRetry={reset} />
    </div>
  );
}
