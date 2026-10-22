import 'server-only';
import { publicConfig } from '@/lib/configuration/public';
import type { Backend } from './types';
import { demoBackend } from './demo/backend';
import { LiveBackend } from './live/live-backend';

let live: LiveBackend | null = null;
/** Selects the backend from NEXT_PUBLIC_APP_MODE. There is no automatic fallback between modes. */
export function getBackend(): Backend {
  if (publicConfig.appMode === 'demo') return demoBackend;
  return (live ??= new LiveBackend());
}
