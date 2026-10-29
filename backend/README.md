# LogiResolve backend — first AWS development slice

TypeScript CDK app and Lambda services for the **`logiresolve-dev`** environment in **ap-southeast-2**.
It reuses the frontend's business rules (`../src/lib/domain`) and API contracts (`../src/lib/api/endpoints.ts`,
`../src/lib/api/contracts.ts`) unchanged, so the live API answers exactly like demo mode.

> **Status: superseded, never deployed.** The LogiResolve backend that is actually deployed (API `18pvkex1t4`,
> Lambdas `logiresolve-dev-*`, table `logiresolve-dev-core`, pool `ap-southeast-2_36ZOu7T92`) was built separately and
> is what the app uses: see [docs/LIVE_INTEGRATION.md](../docs/LIVE_INTEGRATION.md). This CDK slice reuses the same
> names, so `bin/app.ts` refuses account 465078122271 and `npm run seed` refuses to run unless
> `LOGIRESOLVE_ALLOW_CDK_SLICE=yes` is set in a **separate** account. Do not deploy it next to the live backend.

## What this slice creates

| Resource | Name | Notes |
|---|---|---|
| CloudFormation stack | `logiresolve-dev` | 51 resources, all tagged `Project=LogiResolve`, `Environment=dev` |
| DynamoDB table | `logiresolve-dev-core` | On-demand, PITR on, TTL `expiresAt`, GSI1–GSI5 (keys in `core/keys.ts`), removal policy DESTROY (dev) |
| Cognito user pool | `logiresolve-dev-users` | Lite tier, **no self sign-up**, email sign-in, 12-char password policy, MFA optional (dev) |
| Cognito groups | `logiresolve-customers`, `-support-agents`, `-operations-leads`, `-administrators` | Map to the 4 app roles |
| Cognito app client | `logiresolve-dev-web` | Public client (no secret), Authorization Code + PKCE, callback `http://localhost:3000/auth/callback` only |
| Cognito app client | `logiresolve-dev-contract-tests` | `ADMIN_USER_PASSWORD_AUTH` only (needs IAM credentials), 15-min tokens |
| Cognito domain | `logiresolve-dev-auth-<account>` | Hosted login (classic) |
| API Gateway (REST) | `logiresolve-dev-api`, stage `v1` | Regional, 10 rps / burst 20, access logs, X-Ray, body validation for `POST /cases`, error envelope for gateway errors |
| Lambda | `lr-admin-dev` | `GET /health` (256 MB) — GetItem on the `HEALTH` key only |
| Lambda | `lr-shipments-dev` | `GET /shipments/{id}`, `/events`, `/cases` — GetItem + Query on table and GSI1 |
| Lambda | `lr-cases-dev` | `POST /cases` (createInvestigation) — reads + Put/Update/ConditionCheck limited to `CASE#`, `OPENCASE#`, `IDEM#`, `VERIFY#`, `COUNTER#CASE` keys |
| Log groups | `/aws/lambda/lr-*-dev`, `/aws/apigateway/logiresolve-dev-api` | 14-day retention, JSON structured logs, no bodies/tokens/PII |
| API Gateway account setting | CloudWatch logging role | Account-wide setting required for access logs (retained on destroy) |

All Lambdas: Node.js 24.x, arm64, 10 s timeout, own IAM role with inline least-privilege policies (no managed
policies; `Resource: "*"` only for X-Ray, which has no resource-level permissions).

**Not created (cost guard rails, asserted in `test/infra.test.ts`):** VPC, NAT gateways, CloudFront, WAF, custom
domains, KMS customer keys, provisioned/reserved concurrency, Cognito Plus/Essentials features, public sign-up,
Route 53 records. There are no hourly-billed resources; costs are pay-per-request (Lambda, API Gateway, DynamoDB),
plus small storage for logs, PITR and CDK assets.

### Why tokens are verified in Lambda, not by an API Gateway authorizer

Public tracking routes must work without a token (they return the public view). A Cognito authorizer rejects
requests without a token, so each Lambda verifies the access token itself with `aws-jwt-verify` (JWKS signature,
issuer, `client_id`, `token_use=access`, expiry). A present-but-invalid token gets **401**, never anonymous access.
Roles come from `cognito:groups`; customer ownership comes from an `IDENTITY#{sub}` link item in DynamoDB that an
administrator writes. (Putting a custom `customer_id` claim in access tokens needs a paid Cognito tier.)

## Endpoints in this slice

Same paths and envelope as [docs/API_CONTRACTS.md](../docs/API_CONTRACTS.md). `meta.source` is `live` and
`meta.simulated` is `false`.

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/health` | none | `{ status, mode:"live", checks:{ dynamodb } }` — only claims what it checked |
| GET | `/shipments/{shipmentId}` | optional | Public / owner / staff view (same privacy rules as demo) |
| GET | `/shipments/{shipmentId}/events` | optional | Newest first |
| GET | `/shipments/{shipmentId}/cases` | optional | Case references (needed by the tracking page) |
| POST | `/cases` | optional | createInvestigation. Requires `Idempotency-Key`. Anonymous callers must send `verification.postcode` (5 wrong attempts → 429 for an hour). One transaction writes the case, audit entries, the open-case lock and the idempotency record. |

## Run and test locally (no AWS needed)

```bash
cd backend
npm install
npm run typecheck
npm test              # 42 tests: infrastructure assertions, DynamoDB command shapes, contract suite vs handlers
npm run synth         # CloudFormation + cdk-nag AwsSolutions checks (fails on unacknowledged findings)
npm run local-api     # handlers on http://localhost:4010 with in-memory data (anonymous only)
```

To see the unchanged Next.js app in live mode against the local API (from the repo root, in another terminal):

```bash
NEXT_PUBLIC_APP_MODE=live LOGIRESOLVE_API_BASE_URL=http://localhost:4010 npm run dev
```

## Deploy to your AWS dev account

You run these steps yourself. Never paste access keys or passwords into chat, files or tickets.

**1. Tools and sign-in** (one-off)

```bash
brew install awscli                       # AWS CLI v2
aws configure sso                          # profile name: logiresolve-dev, region: ap-southeast-2
aws sso login --profile logiresolve-dev
export AWS_PROFILE=logiresolve-dev AWS_REGION=ap-southeast-2
aws sts get-caller-identity                # confirm the dev account ID
```

The identity needs permission to deploy CloudFormation via the CDK bootstrap roles, plus (for seeding and contract
tests) DynamoDB `Scan`, `BatchWriteItem`, `PutItem`, `DeleteItem` on `logiresolve-dev-core` and Cognito
`AdminCreateUser`, `AdminSetUserPassword`, `AdminAddUserToGroup`, `AdminInitiateAuth`, `AdminDeleteUser` on the pool.

**2. Bootstrap CDK** (once per account and region; creates the `CDKToolkit` stack with an assets bucket and roles)

```bash
cd backend
npx cdk bootstrap aws://<ACCOUNT_ID>/ap-southeast-2
```

**3. Review, then deploy**

```bash
npm run synth
npm run diff          # review every resource and IAM change before deploying
npm run deploy        # asks for approval on IAM/security changes; writes cdk-outputs.json
```

**4. Seed dev data and run the contract tests against AWS**

```bash
npm run seed -- --reset   # dev tables only; shifts the demo timeline so "now" equals the demo clock
npm run test:contract     # resets data, creates 3 temporary Cognito users, runs the suite, deletes the users
```

The remote suite is the same 16 checks that pass locally, run against the real API Gateway, Lambda, DynamoDB and
Cognito. Only when it passes can the slice be called connected.

**5. Verify the deployed resources**

```bash
aws cloudformation describe-stacks --stack-name logiresolve-dev --query 'Stacks[0].[StackStatus,Outputs]'
aws cloudformation list-stack-resources --stack-name logiresolve-dev --query 'StackResourceSummaries[].[LogicalResourceId,ResourceType,ResourceStatus]' --output table
curl -s "$(jq -r '."logiresolve-dev".ApiUrl' cdk-outputs.json)health"
aws logs tail /aws/lambda/lr-shipments-dev --since 10m
```

**6. Point the Next.js app at the dev API** (`.env.local` in the repo root)

```bash
NEXT_PUBLIC_APP_MODE=live
LOGIRESOLVE_API_BASE_URL=<ApiUrl from cdk-outputs.json, without the trailing slash>
COGNITO_USER_POOL_ID=<UserPoolId>
COGNITO_CLIENT_ID=<WebClientId>
COGNITO_DOMAIN=<CognitoDomain>
COGNITO_ISSUER=<CognitoIssuer>
```

Public tracking pages then load from AWS. Signed-in features still need the Next.js `/auth/*` routes (not in this
slice), and the endpoints not listed above return 404 until later slices implement them. Demo mode is unaffected:
leave `NEXT_PUBLIC_APP_MODE=demo` (the default) to keep using in-memory data.

**Remove everything**

```bash
npm run destroy   # deletes the stack, table, user pool and log groups (dev removal policies)
```

The API Gateway account-level CloudWatch role is retained (it's an account setting other APIs may rely on).

## Layout

```
bin/app.ts              CDK app (region guard, cdk-nag)
lib/dev-stack.ts        The stack
core/                   Shared Lambda code: http pipeline, auth, keys, repositories, shipment view, createInvestigation
services/               Lambda entry points (admin, shipments, cases)
scripts/                fixtures (time-shifted demo data), seed, local API, outputs loader
test/                   infra assertions, repository command shapes, contract suite (local + remote)
```
