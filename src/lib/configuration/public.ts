/**
 * Browser-safe configuration. Only NEXT_PUBLIC_* values belong here; they are inlined into the
 * client bundle at build time, so they must never contain secrets.
 */
export type AppMode = 'demo' | 'live';

export const publicConfig = {
  appMode: (process.env.NEXT_PUBLIC_APP_MODE === 'live' ? 'live' : 'demo') as AppMode,
  appEnv: process.env.NEXT_PUBLIC_APP_ENV ?? 'development',
  demoClock: process.env.NEXT_PUBLIC_DEMO_CLOCK === 'real' ? 'real' : 'fixed',
  /** Browser request timeout. Matches the prototype's 8 seconds. */
  requestTimeoutMs: 8000,
  awsRegion: process.env.NEXT_PUBLIC_AWS_REGION ?? 'ap-southeast-2',
} as const;

export const isDemoMode = () => publicConfig.appMode === 'demo';
