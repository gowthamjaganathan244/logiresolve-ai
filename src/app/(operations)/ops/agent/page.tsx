import type { Metadata } from 'next';
import { RequirePerm } from '@/lib/auth/guard';
import { AgentWorkspace } from '@/components/contact-center/AgentWorkspace';
import { LiveAgentWorkspace } from '@/components/contact-center/LiveAgentWorkspace';
import { publicConfig } from '@/lib/configuration/public';

export const metadata: Metadata = { title: 'Agent workspace' };

export default function AgentPage() {
  return <RequirePerm perm="contacts.handle">{publicConfig.appMode === 'live' ? <LiveAgentWorkspace /> : <AgentWorkspace />}</RequirePerm>;
}
