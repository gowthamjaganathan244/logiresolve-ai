import type { Metadata } from 'next';
import { RequirePerm } from '@/lib/auth/guard';
import { AgentWorkspace } from '@/components/contact-center/AgentWorkspace';

export const metadata: Metadata = { title: 'Agent workspace' };

export default function AgentPage() {
  return (
    <RequirePerm perm="contacts.handle">
      <AgentWorkspace />
    </RequirePerm>
  );
}
