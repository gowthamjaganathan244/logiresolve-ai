'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import type { PublicSession } from '@/lib/auth/public-session';
import { SessionProvider } from './SessionProvider';

export function AppProviders({ session, children }: { session: PublicSession; children: ReactNode }) {
  const [qc] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // The API returns explicit retryable errors; screens offer "Try again" instead of silent retries.
          queries: { retry: false, staleTime: 5_000, refetchOnWindowFocus: false },
          mutations: { retry: false },
        },
      }),
  );
  return (
    <QueryClientProvider client={qc}>
      <SessionProvider session={session}>{children}</SessionProvider>
    </QueryClientProvider>
  );
}
