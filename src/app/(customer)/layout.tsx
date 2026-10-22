import type { ReactNode } from 'react';
import { CustomerShell } from '@/components/navigation/Shells';

export default function CustomerLayout({ children }: { children: ReactNode }) {
  return <CustomerShell>{children}</CustomerShell>;
}
