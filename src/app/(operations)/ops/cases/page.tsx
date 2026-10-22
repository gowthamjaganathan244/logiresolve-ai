import type { Metadata } from 'next';
import { RequirePerm } from '@/lib/auth/guard';
import { CasesView } from '@/components/cases/CasesView';

export const metadata: Metadata = { title: 'Cases' };

export default function CasesPage() {
  return (
    <RequirePerm perm="cases.view">
      <CasesView />
    </RequirePerm>
  );
}
