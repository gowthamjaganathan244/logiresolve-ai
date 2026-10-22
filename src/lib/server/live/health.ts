import 'server-only';
/**
 * Live integration health. A service is reported CONNECTED only when its backend health check
 * returns success; configuration alone yields NOT_CONNECTED. Not used in demo mode.
 */
import { serverConfig } from '@/lib/configuration/server';
import type { IntegrationStatus } from '@/lib/domain/types';

export async function apiGatewayHealth(timeoutMs = 3000): Promise<IntegrationStatus> {
  const base = serverConfig().LOGIRESOLVE_API_BASE_URL;
  if (!base) return 'NOT_CONNECTED';
  try {
    const res = await fetch(`${base.replace(/\/$/, '')}/health`, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
    const body = (await res.json().catch(() => ({}))) as { status?: string };
    return res.ok && body.status === 'ok' ? 'CONNECTED' : 'DEGRADED';
  } catch {
    return 'DEGRADED';
  }
}
