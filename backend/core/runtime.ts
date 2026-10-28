/** Production wiring for Lambda: DynamoDB repository + Cognito token verifier from environment variables. Created once per container. */
import { cognitoVerifier } from './auth';
import { DynamoRepository } from './dynamo-repository';
import type { Deps } from './http';

let cached: Deps | null = null;
const required = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
};
export function lambdaDeps(): Deps {
  if (!cached) {
    cached = {
      repo: new DynamoRepository(required('TABLE_NAME')),
      verifier: cognitoVerifier(required('USER_POOL_ID'), required('COGNITO_CLIENT_IDS').split(',')),
      now: () => Date.now(),
    };
  }
  return cached;
}
