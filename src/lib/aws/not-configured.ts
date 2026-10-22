import { ApiFailure } from '@/lib/api/result';

/** Thrown by every live adapter placeholder. Never caught and replaced with demo data. */
export const notConfigured = (service: string): never => {
  throw new ApiFailure('NOT_CONFIGURED', `${service} is not connected yet. This feature is available in demonstration mode only.`);
};
