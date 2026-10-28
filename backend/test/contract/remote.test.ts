/**
 * Contract suite against the DEPLOYED dev API (real API Gateway, Lambda, DynamoDB, Cognito).
 * Runs only when backend/cdk-outputs.json exists (written by `npm run deploy`). It:
 *   1. resets and re-seeds the dev table,
 *   2. creates three temporary Cognito users with random passwords (never stored or printed),
 *   3. runs the shared suite with their access tokens,
 *   4. deletes the users and their identity links.
 */
import { randomBytes } from 'node:crypto';
import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  AdminInitiateAuthCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import { key } from '../../core/keys';
import { hasOutputs, loadOutputs } from '../../scripts/outputs';
import { seedTable } from '../../scripts/seed';
import { defineContractSuite, type Res } from './suite';

const deployed = hasOutputs();
const region = 'ap-southeast-2';
const users: { username: string; sub: string; token: string }[] = [];
const tokens = { customer: '', agent: '', lead: '' };

describe.skipIf(!deployed)('deployed dev API', () => {
  const out = deployed ? loadOutputs() : null;
  const cognito = new CognitoIdentityProviderClient({ region });
  const doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region }));

  async function makeUser(role: keyof typeof tokens, group: string, link: Record<string, string>) {
    const username = `lr-contract-${role}-${randomBytes(4).toString('hex')}@example.com`;
    const password = `Lr!${randomBytes(18).toString('base64url')}9a`;
    const created = await cognito.send(
      new AdminCreateUserCommand({
        UserPoolId: out!.UserPoolId,
        Username: username,
        MessageAction: 'SUPPRESS',
        UserAttributes: [
          { Name: 'email', Value: username },
          { Name: 'email_verified', Value: 'true' },
        ],
      }),
    );
    const sub = created.User?.Attributes?.find((a) => a.Name === 'sub')?.Value ?? '';
    await cognito.send(
      new AdminSetUserPasswordCommand({ UserPoolId: out!.UserPoolId, Username: username, Password: password, Permanent: true }),
    );
    await cognito.send(new AdminAddUserToGroupCommand({ UserPoolId: out!.UserPoolId, Username: username, GroupName: group }));
    await doc.send(new PutCommand({ TableName: out!.TableName, Item: { ...key.identity(sub), entity: 'IdentityLink', data: link } }));
    const auth = await cognito.send(
      new AdminInitiateAuthCommand({
        UserPoolId: out!.UserPoolId,
        ClientId: out!.ContractTestClientId,
        AuthFlow: 'ADMIN_USER_PASSWORD_AUTH',
        AuthParameters: { USERNAME: username, PASSWORD: password },
      }),
    );
    const token = auth.AuthenticationResult?.AccessToken ?? '';
    users.push({ username, sub, token });
    tokens[role] = token;
  }

  beforeAll(async () => {
    await seedTable(out!.TableName, { reset: true });
    await makeUser('customer', 'logiresolve-customers', { customerId: 'CUST-104', displayName: 'Priya Raman' });
    await makeUser('agent', 'logiresolve-support-agents', { staffId: 'AG-01', displayName: 'Jordan Lee' });
    await makeUser('lead', 'logiresolve-operations-leads', { staffId: 'LD-01', displayName: 'Hannah Park' });
  });
  afterAll(async () => {
    for (const u of users) {
      await cognito.send(new AdminDeleteUserCommand({ UserPoolId: out!.UserPoolId, Username: u.username })).catch(() => {});
      await doc.send(new DeleteCommand({ TableName: out!.TableName, Key: key.identity(u.sub) })).catch(() => {});
    }
  });

  defineContractSuite('deployed dev API', () => ({
    async request(method, path, opts = {}) {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (opts.token) headers.authorization = `Bearer ${opts.token}`;
      if (opts.idempotencyKey) headers['idempotency-key'] = opts.idempotencyKey;
      if (opts.requestId) headers['x-request-id'] = opts.requestId;
      const res = await fetch(out!.ApiUrl.replace(/\/$/, '') + path, {
        method,
        headers,
        body: opts.rawBody ?? (opts.body ? JSON.stringify(opts.body) : undefined),
      });
      return {
        status: res.status,
        headers: Object.fromEntries(res.headers.entries()),
        body: await res.json().catch(() => null),
      } satisfies Res;
    },
    tokens: () => tokens,
    store: 'dynamodb',
    async eventually(fn, ok) {
      let last = await fn();
      for (let i = 0; i < 10 && !ok(last); i++) {
        await new Promise((r) => setTimeout(r, 500));
        last = await fn();
      }
      return last;
    },
  }));
});

it.skipIf(deployed)('remote contract tests are skipped until `npm run deploy` writes cdk-outputs.json', () => {
  expect(deployed).toBe(false);
});
