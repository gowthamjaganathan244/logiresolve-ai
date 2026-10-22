'use client';
import { useEffect } from 'react';
import { ErrorState } from '@/components/ui/States';

/** Last-resort boundary for unexpected rendering errors. Shows no internal details. */
export default function GlobalRouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('Route error', error.digest ?? '');
  }, [error]);
  return (
    <div className="card" style={{ maxWidth: 560, margin: '40px auto' }}>
      <ErrorState
        title="Something went wrong"
        body="This screen couldn’t be shown. Nothing was changed. Try again, or go back to tracking."
        onRetry={reset}
      />
    </div>
  );
}
