# AWS integration roadmap

The order to replace demonstration adapters with real AWS services. Each step lists what it unblocks and how to verify
it before moving on. Security prerequisites come before any public exposure. Details per service are in
[AWS_INTEGRATION_REQUIREMENTS.md](AWS_INTEGRATION_REQUIREMENTS.md).

The app keeps working in demo mode at every step. Switch an environment to `NEXT_PUBLIC_APP_MODE=live` only when steps
1–6 are complete for it; live mode never falls back to demo data.

| # | Step | Depends on | App changes | Verify before continuing |
|---|---|---|---|---|
| 0 | **Foundation**: accounts, SSO, budgets, CloudTrail, GuardDuty, GitHub OIDC deploy role, CDK bootstrap (ap-southeast-2 + us-east-1) | — | Add `infra/` CDK app | Deploy an empty stack from CI; budget alert email received |
| 1 | **Cognito** + server-side sessions (PKCE) and backend authorisation | 0 | `/auth/*` routes; replace `sessionFromCookieValue` with verified tokens; disable role switcher in live | Each group lands on the right screens; customers get 403 on `/api/v1/cases` |
| 2 | **API Gateway** (REST, Cognito authorizer, `/health`, access logs, throttling) | 1 | `LOGIRESOLVE_API_BASE_URL`; Admin integration status from health checks | `GET /v1/health` OK; unauthorised calls rejected at the gateway |
| 3 | **Lambda** skeleton sharing `src/lib/domain` and Zod contracts | 2 | Extract domain + contracts into a shared package | Contract tests (same as `demo-backend.test.ts`) run against Lambda handlers locally |
| 4 | **DynamoDB** single table + GSIs, migration/seed script from demo fixtures (dev only) | 3 | — | Conditional writes reject stale versions; GSI queries return expected pages |
| 5 | **Shipment tracking endpoints** + carrier ingest (`lr-shipments`, `lr-tracking-ingest`) | 4, carrier data source | — | Tracking page in `stg` live mode matches the shipment record; public vs owner views correct |
| 6 | **Case management endpoints** (`lr-cases`, `lr-case-actions`, `lr-metrics`), idempotency store | 4 | — | Full Playwright suite passes against `stg` with live mode (minus contact centre and assistant) |
| 7 | **Private S3 evidence** + presigned uploads + GuardDuty Malware Protection | 6, KMS | Wire `createUploadUrl` URL into the upload flow | EICAR test file is quarantined; clean file becomes `CLEAN`; public GET denied |
| 8 | **EventBridge** bus, scan-gap scheduler, notifications via SQS; Step Functions only for claim review/address change if needed | 6 | — | Scan-gap alerts appear on schedule; DLQs empty; notification sent to a test inbox |
| 9 | **Bedrock** model access + **AgentCore Runtime** with `lr-assistant-proxy` | 1, 2, quotas | `sendAssistantMessage` routed to the runtime | The 10 demo scenarios produce the same outcome classes; no mutation without approval |
| 10 | **Knowledge Base**, **Memory**, **Gateway** (8 tools), **Identity**, **Guardrails** | 9, approved policy documents | Retrieval passages show real policy citations | Red-team prompts blocked; owner-only data never returned to public sessions |
| 11 | **Amazon Connect** instance, queues, flows, approved origins; embed CCP (Connect Streams) | 1, 6 | Replace demo contact controls with Streams; keep API for callbacks/wrap-up | Agent accepts a real test chat from *Speak to a person* with transcript and attributes |
| 12 | **Lex V2** `ParcelHelpBot` (en_AU) + fulfilment Lambda; associate with Connect | 11 | — | Test calls route by intent with correct slots |
| 13 | **Contact Lens** (real-time), Comprehend only for gaps; Polly voice via Connect | 11 | Sentiment card reads Contact Lens segments | Per-turn sentiment visible on a live test call |
| 14 | **Production hosting**: Amplify (if Next 16 supported) or OpenNext/ECS, CloudFront, ACM (us-east-1), Route 53 | 1–6 for live; can host demo mode earlier | — | Security headers present; SSR and `/api/v1` work through CloudFront |
| 15 | **WAF** (CloudFront + API Gateway), Shield Standard, dashboards, alarms, CI/CD gates (typecheck, lint, unit, e2e, a11y) | 14 | — | WAF rate rules block a scripted burst; alarms fire in a game day; rollback tested |

## Hosting the demo publicly before live integration

You can deploy demo mode earlier (step 14 with only steps 0 and 15's WAF). Use a **single long-running container**
(ECS Fargate, one task) so every visitor sees one consistent in-memory dataset, keep `NEXT_PUBLIC_APP_MODE=demo`, and
add WAF rate limits. On serverless SSR (Amplify, Lambda) each instance has its own demo data, so a case created on one
instance may not appear on another.

## Definition of done for "live"

- No screen shows **Simulated** for an action that a live service performed; live results show **Confirmed**.
- Every Admin integration status comes from a health check; nothing is "Connected" from configuration alone.
- Playwright, accessibility and contract suites pass against staging in live mode.
- Runbooks, alarms and budgets are in place; data retention and privacy settings are approved.
