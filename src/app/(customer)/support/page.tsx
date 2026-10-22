import type { Metadata } from 'next';
import { SupportHub } from '@/components/support/SupportHub';

export const metadata: Metadata = { title: 'Help centre' };

export default function SupportPage() {
  return <SupportHub />;
}
