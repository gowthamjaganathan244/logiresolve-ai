import type { Metadata } from 'next';
import { RequirePerm } from '@/lib/auth/guard';
import { CaseDetailView } from '@/components/cases/CaseDetailView';

type Props = { params: Promise<{ caseId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { caseId } = await params;
  return { title: `Case ${decodeURIComponent(caseId).slice(0, 48)}` };
}

export default async function CaseDetailPage({ params }: Props) {
  const { caseId } = await params;
  // Demo IDs are C-83921 (upper case); AWS IDs are LR-<hex> and their case matters.
  const raw = decodeURIComponent(caseId).trim().slice(0, 48);
  const id = /^lr-/i.test(raw) ? 'LR-' + raw.slice(3) : raw.toUpperCase();
  return (
    <RequirePerm perm="cases.view">
      <CaseDetailView key={id} caseId={id} />
    </RequirePerm>
  );
}
