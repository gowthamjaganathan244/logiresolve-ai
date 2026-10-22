import type { Metadata } from 'next';
import { RequirePerm } from '@/lib/auth/guard';
import { CaseDetailView } from '@/components/cases/CaseDetailView';

type Props = { params: Promise<{ caseId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { caseId } = await params;
  return { title: `Case ${decodeURIComponent(caseId).slice(0, 12)}` };
}

export default async function CaseDetailPage({ params }: Props) {
  const { caseId } = await params;
  const id = decodeURIComponent(caseId).toUpperCase().slice(0, 12);
  return (
    <RequirePerm perm="cases.view">
      <CaseDetailView key={id} caseId={id} />
    </RequirePerm>
  );
}
