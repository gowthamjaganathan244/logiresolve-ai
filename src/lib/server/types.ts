import type { EndpointName } from '@/lib/api/endpoints';
import type { ParsedParams, Responses } from '@/lib/api/contracts';
import type { DemoUser } from '@/lib/domain/roles';
import type { Role } from '@/lib/domain/types';

/** Everything a backend needs to know about the caller. Built by the route handler from the session. */
export interface RequestContext {
  role: Role;
  user: DemoUser;
  requestId: string;
  idempotencyKey?: string;
  /** Live mode: the caller's access token, forwarded to API Gateway. Never logged. */
  accessToken?: string;
}

/**
 * A backend implements every endpoint in the registry. The demo backend answers from memory; the
 * live backend forwards to API Gateway. Screens never know which one they are talking to.
 */
export interface Backend {
  readonly source: 'demo' | 'live';
  handle<N extends EndpointName>(name: N, params: ParsedParams<N>, ctx: RequestContext): Promise<Responses[N]>;
}
