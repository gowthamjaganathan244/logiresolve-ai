import 'server-only';
import { z } from 'zod';
import { publicConfig } from './public';

/**
 * Server-only configuration. These values never reach the browser. In live mode the API base URL
 * and Cognito settings are required; when they are missing the live adapter fails with
 * NOT_CONFIGURED rather than falling back to demo data.
 *
 * A value being present does NOT mean the integration works. Connectivity is only reported after
 * a backend health check succeeds (see lib/server/live/health.ts).
 */
const optionalUrl = z.preprocess((v) => (v === '' ? undefined : v), z.string().url().optional());
const optional = z.preprocess((v) => (v === '' ? undefined : v), z.string().optional());

const schema = z.object({
  LOGIRESOLVE_API_BASE_URL: optionalUrl,
  LOGIRESOLVE_API_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(8000),
  /** How the ID token is sent: raw (API Gateway REST Cognito authorizer, default) or bearer. */
  LOGIRESOLVE_API_AUTH_SCHEME: z.enum(['raw', 'bearer']).default('raw'),
  AWS_REGION: z.string().default('ap-southeast-2'),
  COGNITO_USER_POOL_ID: optional,
  COGNITO_CLIENT_ID: optional,
  COGNITO_DOMAIN: optionalUrl,
  COGNITO_ISSUER: optionalUrl,
  SESSION_COOKIE_NAME: z.string().default('lr_session'),
  AGENTCORE_RUNTIME_ARN: optional,
  AGENTCORE_GATEWAY_URL: optionalUrl,
  BEDROCK_KNOWLEDGE_BASE_ID: optional,
  BEDROCK_GUARDRAIL_ID: optional,
  BEDROCK_GUARDRAIL_VERSION: optional,
  AGENTCORE_MEMORY_ID: optional,
  CONNECT_INSTANCE_ID: optional,
  CONNECT_INSTANCE_URL: optionalUrl,
  LEX_BOT_ID: optional,
  LEX_BOT_ALIAS_ID: optional,
  EVIDENCE_BUCKET: optional,
  KB_DOCUMENTS_BUCKET: optional,
  EVENT_BUS_NAME: optional,
  DYNAMODB_TABLE: optional,
});

export type ServerConfig = z.infer<typeof schema> & { appMode: typeof publicConfig.appMode };

let cached: ServerConfig | null = null;
export function serverConfig(): ServerConfig {
  if (!cached) cached = { ...schema.parse(process.env), appMode: publicConfig.appMode };
  return cached;
}
