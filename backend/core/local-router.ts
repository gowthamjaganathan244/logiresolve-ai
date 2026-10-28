/**
 * Routes API Gateway-shaped events to the same handlers the Lambdas use, without AWS.
 * Used by the local contract tests and `npm run local-api`.
 */
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { createHandler, type Deps } from './http';
import { casesImpls, health, shipmentsImpls } from './services';

export function localDispatch(deps: Deps) {
  const shipments = createHandler(shipmentsImpls, () => deps);
  const cases = createHandler(casesImpls, () => deps);
  return async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
    if (event.path === '/health' && event.httpMethod === 'GET') {
      const body = await health(deps);
      return { statusCode: body.status === 'ok' ? 200 : 503, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
    }
    if (event.path.startsWith('/shipments/')) return shipments(event, { awsRequestId: crypto.randomUUID() });
    if (event.path === '/cases') return cases(event, { awsRequestId: crypto.randomUUID() });
    return {
      statusCode: 404,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'No such API route.', retryable: false },
        meta: { source: 'live', simulated: false },
      }),
    };
  };
}

export function toEvent(
  method: string,
  pathWithQuery: string,
  headers: Record<string, string>,
  body?: string,
  sourceIp = '127.0.0.1',
): APIGatewayProxyEvent {
  const url = new URL(pathWithQuery, 'http://local');
  const q = Object.fromEntries(url.searchParams.entries());
  return {
    httpMethod: method,
    path: decodeURIComponent(url.pathname),
    headers,
    multiValueHeaders: {},
    queryStringParameters: Object.keys(q).length ? q : null,
    multiValueQueryStringParameters: null,
    pathParameters: null,
    stageVariables: null,
    body: body ?? null,
    isBase64Encoded: false,
    resource: url.pathname,
    requestContext: { identity: { sourceIp } } as APIGatewayProxyEvent['requestContext'],
  };
}
