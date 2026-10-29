import 'server-only';
import type { EndpointName } from '@/lib/api/endpoints';
import { publicConfig } from '@/lib/configuration/public';
import type { Backend } from './types';
import { demoBackend } from './demo/backend';
import { LiveBackend, isLiveEndpoint } from './live/live-backend';

/**
 * Where each endpoint is served from.
 * - Demo mode: everything from the in-memory demo backend (clearly labelled Simulated).
 * - Live mode: only the eight endpoints the deployed AWS API implements, sent to AWS. Everything
 *   else (staff case queue, monitoring, metrics, analytics, contact centre, admin, damage reports,
 *   address changes, live-chat handover) is unavailable: there is no fallback to demo data.
 */
export type Route = 'demo' | 'live' | 'unavailable';
export function routeFor(name: EndpointName): Route {
  if (publicConfig.appMode === 'demo') return 'demo';
  return isLiveEndpoint(name) ? 'live' : 'unavailable';
}

let live: LiveBackend | null = null;
export function backendFor(route: Route): Backend {
  return route === 'live' ? (live ??= new LiveBackend()) : demoBackend;
}
