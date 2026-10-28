/**
 * Structured JSON logging. One line per request with request ID, endpoint, status and latency.
 * Never logs request bodies, tokens, addresses, names or other personal data.
 */
export interface LogEntry {
  level: 'info' | 'warn' | 'error';
  msg: string;
  requestId?: string;
  awsRequestId?: string;
  endpoint?: string;
  status?: number;
  code?: string;
  latencyMs?: number;
  role?: string;
  authenticated?: boolean;
  [k: string]: unknown;
}
const SILENT = () => process.env.VITEST === 'true' || process.env.LOG_SILENT === '1';

export const log = (e: LogEntry) => {
  if (SILENT()) return;
  const line = { service: process.env.SERVICE_NAME ?? 'logiresolve', env: process.env.APP_ENV ?? 'dev', ...e };
  // With the Lambda JSON log format, an object argument is emitted as structured JSON.
  (e.level === 'error' ? console.error : e.level === 'warn' ? console.warn : console.info)(line);
};
