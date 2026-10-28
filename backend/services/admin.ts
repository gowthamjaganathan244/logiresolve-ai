// lr-admin-dev: GET /health. Reports only what it checked (DynamoDB reachability); never other services.
import type { APIGatewayProxyEvent, APIGatewayProxyResult, Context } from 'aws-lambda';
import { DynamoRepository } from '../core/dynamo-repository';
import { log } from '../core/logger';
import { health } from '../core/services';

let repo: DynamoRepository | null = null;
export async function handler(event: APIGatewayProxyEvent, context?: Pick<Context, 'awsRequestId'>): Promise<APIGatewayProxyResult> {
  const t0 = Date.now();
  repo ??= new DynamoRepository(process.env.TABLE_NAME ?? '');
  const body = await health({ repo });
  const statusCode = body.status === 'ok' ? 200 : 503;
  log({
    level: statusCode === 200 ? 'info' : 'error',
    msg: 'health',
    awsRequestId: context?.awsRequestId,
    endpoint: `${event.httpMethod} ${event.path}`,
    status: statusCode,
    latencyMs: Date.now() - t0,
  });
  return { statusCode, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body: JSON.stringify(body) };
}
