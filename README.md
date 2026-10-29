# LogiResolve AI

A web-first logistics customer-operations platform on AWS. Customers track parcels, see their real tracking
history and cases, and ask an AI assistant about delivery problems; support agents, operations leads and
administrators investigate shipments and cases from a staff console.

> **Synthetic data, real AWS.** The shipments, events and cases are synthetic portfolio data, but in live mode they
> are stored in Amazon DynamoDB and read through Amazon API Gateway and AWS Lambda with Amazon Cognito sign-in, and
> the assistant runs on Amazon Bedrock AgentCore. Demo mode (the default) runs the same UI on in-memory demo data and
> labels every action *Simulated*.

## What runs where (live mode)

```
Browser ──HTTPS──► Next.js 16 server (this repo)
                    ├─ /api/auth/*   Cognito SRP sign-in, MFA, refresh, sign-out (tokens stay on the server)
                    ├─ /api/v1/*     BFF: verifies the session, checks the role's permission, calls AWS
                    └─ pages         server-side access checks per route
                         │  Cognito ID token (Authorization header)
                         ▼
               Amazon API Gateway (REST, stage v1, Cognito authorizer)
                ├─ /shipments/{id}, /events, /cases      ─► Lambda (Node 22) ─► DynamoDB logiresolve-dev-core
                ├─ /cases/{id}, /investigation, /redelivery, /escalate ─► Lambda ─► DynamoDB
                ├─ /assistant/message                    ─► Lambda (Python 3.12) ─► Bedrock AgentCore runtime
                │                                            (Strands agent, Amazon Nova Lite, Knowledge Base on S3 Vectors)
                └─ /staff/shipments, /staff/cases, /staff/summary and staff detail routes ─► staff Lambda ─► DynamoDB
```

| AWS service | Used for | Status |
|---|---|---|
| Amazon Cognito (user pool, 4 groups) | Sign-in, MFA, roles from `cognito:groups` | Implemented |
| Amazon API Gateway (REST, Cognito authorizer) | Customer, case, assistant and staff routes | Implemented |
| AWS Lambda | Shipments, events, cases, assistant, staff | Implemented |
| Amazon DynamoDB (`logiresolve-dev-core`) | Shipments, tracking events, cases, audit | Implemented |
| Amazon Bedrock AgentCore + Nova Lite + Knowledge Base | AI assistant | Implemented |
| Amazon Connect, Lex, Polly, carrier feeds, approval workflows, monitoring alarms | — | **Not implemented** (shown as “Not connected” / “Not tracked”) |

## Roles

Roles come only from verified Cognito groups; the role a user picks is checked on the server for every page and API call.

| Role | Cognito group | Can |
|---|---|---|
| Customer | `logiresolve-customers` | Track **own** shipments, see own cases, request redelivery/escalation, use the assistant |
| Support Agent | `logiresolve-support-agents` | Staff shipment tracking, case list and detail, agent workspace |
| Operations Lead | `logiresolve-operations-leads` | Agent access + operations overview/summary, monitoring, analytics |
| Administrator | `logiresolve-administrators` | Lead access + administration (verified access, AWS connection evidence, permissions) |

Accounts in several groups choose a role after sign-in and can switch between the roles their groups grant.

## AI assistant

The assistant calls `POST /assistant/message`, which runs the LogiResolve agent on Bedrock AgentCore. The app keeps
the backend's `verifiedCases` authoritative and checks every reply before showing it:

- removes email framing, signatures, SOP citations and raw status codes; answers stay short and direct;
- withholds a reply that names a date or case not in the records, or claims an action or outcome the records
  don't show, and answers from the records instead (the panel says so);
- answers “when will it arrive?” from the shipment record (original date, delay, scan gap, whether an updated
  estimate exists), never estimating a date;
- distinguishes “no tracking update” from “the parcel hasn't moved”;
- proposes actions only from app rules, and nothing is written until the customer confirms.

## Security

- Server-side Cognito SRP sign-in; ID tokens verified (signature, issuer, audience, `token_use`, expiry).
- Tokens sealed (AES-256-GCM) in HttpOnly, Secure, SameSite=Lax cookies; refresh before expiry; absolute lifetime;
  sign-out revokes the refresh token. No tokens in browser storage, URLs or logs.
- CSRF header + Origin check on every state-changing request; per-IP and per-user sign-in limits.
- Role and permission checks in the BFF before any AWS call; the Lambdas enforce ownership and staff groups again.
- Security headers and CSP (`next.config.ts`).

## Quick start

Requirements: Node.js 20.9+ (tested on 22.20), npm 10+.

```bash
npm install
cp .env.example .env.local      # demo mode is the default
npm run dev                     # http://localhost:3000
```

Live mode: copy the live block at the end of `.env.example` into `.env.local`, set your own `SESSION_SECRET`
(`openssl rand -base64 48`), restart and sign in at http://localhost:3000/login.
Details: [docs/LIVE_INTEGRATION.md](docs/LIVE_INTEGRATION.md).

## Deployment

The app is a Next.js server (it signs users in and proxies AWS calls), so it needs a Node.js host, not static hosting.
No hosting is configured in this repository yet; see [docs/FINAL_RELEASE_REPORT.md](docs/FINAL_RELEASE_REPORT.md#deployment)
for the exact steps (container image via the included `Dockerfile`, or AWS Amplify Hosting). Build with
`NEXT_PUBLIC_APP_MODE=live`; set `SESSION_SECRET` and the Cognito/API values as runtime secrets, never in the image.

## Portfolio demo walkthrough

1. **Customer login** at `/login` with a customer-only Cognito account → lands on tracking.
2. **Track shipment** `AU938472` → status, last scan, scan-gap alert.
3. **Tracking history** → the real events from DynamoDB, newest first.
4. **Ask AI** “When will it arrive?” and “What's happening with my case?” → short answers from verified records;
   open *Details* for the case records and source.
5. **View case** `LR-a45e90e6c95e` in *Your cases* → status *Escalation requested*.
6. **Staff investigation**: sign in as a support agent or operations lead → *Cases* → `LR-a45e90e6c95e` → shipment,
   tracking history and the record-based summary; *Overview* and *Monitoring* show the same shipment and status.

### Screenshots

| | |
|---|---|
| Sign-in | `docs/screenshots/login.png` *(add)* |
| Customer tracking + assistant | `docs/screenshots/track.png` *(add)* |
| Operations overview | `docs/screenshots/ops.png` *(add)* |
| Case detail | `docs/screenshots/case.png` *(add)* |

## Known limitations and next steps

- No staff case actions (assign, notes, resolve) in AWS; the console shows none rather than simulating them.
- Priority, SLA, assignment, sentiment and AI-resolution rates aren't recorded: shown as “Not tracked”.
- No Amazon Connect, Lex, Polly, carrier feeds or monitoring alarms.
- Next: staff case-action APIs, a recorded SLA model, CloudWatch alarms, hosted deployment with WAF.

## Demo mode

- The **Demo** button (bottom left) switches role (Customer, Support Agent, Operations Lead, Admin), jumps to
  scenarios, injects faults (service error, timeouts, failing actions) and **resets the demo data**.
- The default role is Operations Lead. The customer role is Priya Raman, who owns AU938472 and AU938989; other
  shipments show the public view and ask for the delivery postcode before changes (the demo shows the postcode as a hint).
- The demo clock starts at **Sun 18 Oct 2026, 14:41 AEDT** and runs in real time. Set `NEXT_PUBLIC_DEMO_CLOCK=real`
  to use the actual Sydney time.

Main scenario: track **AU938472** → *Check this for me* → *Yes, open a delivery investigation* → case **C-83921** is
created → open it in **Ops console → Cases** as an Operations Lead and approve the depot trace.
More scenarios: [docs/DEMO_DATA_CATALOG.md](docs/DEMO_DATA_CATALOG.md) and the *Demo scenarios* table in **Admin**.

## Routes

| Route | Screen | Who |
|---|---|---|
| `/` | Tracking home | Everyone |
| `/track/[shipmentId]` | Shipment details and assistant | Everyone (public view unless owner or staff) |
| `/support` | Help centre | Everyone |
| `/ops` | Operations overview | Agent, Lead, Admin |
| `/ops/agent` | Human agent workspace (simulated Amazon Connect) | Agent, Lead, Admin |
| `/ops/monitor` | Shipment monitoring and proactive alerts | Agent, Lead, Admin (opening cases from alerts: Lead, Admin) |
| `/ops/cases`, `/ops/cases/[caseId]` | Case queue and case detail | Agent, Lead, Admin |
| `/ops/analytics` | Analytics | Lead, Admin |
| `/ops/admin` | Integrations, settings, permissions, demo scenarios | Admin |
| `/login` | Sign in (live: Cognito SRP with MFA, new password, forgot password; demo: role picker) | Everyone |

Access is checked on the server for every page and every API call; hidden buttons are only a convenience.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / server |
| `npm run typecheck` | `tsc --noEmit` (strict) |
| `npm run lint` | ESLint (Next.js core-web-vitals + TypeScript rules) |
| `npm test` | Vitest unit, integration and component tests |
| `npm run test:e2e` | Playwright browser tests (builds must exist: run `npm run build` first; starts `next start` on port 3100) |
| `npm run check` | typecheck + lint + unit tests |
| `npm run build:demo` | Demo-mode production build (use before `npm run test:e2e`; `.env.local` may set live mode) |
| `npm run build:live` / `npm run test:e2e:live` | Live-mode build (`.next-live`) and its browser tests against a local Cognito/API mock |
| `npm run test:aws` | Contract checks against the **real** deployed API (needs test credentials exported in your shell; read-only by default) |
| `npm run test:e2e:aws` | Real-browser check against the app running in live mode on real AWS (read-only) |

First-time Playwright setup: `npx playwright install chromium`.
Visual comparison with the original prototype: start the app on port 3100, then
`node e2e/visual/capture.mjs test-results/visual 1440 light` (writes paired screenshots).

## Configuration

See [.env.example](.env.example). `NEXT_PUBLIC_*` values are compiled into the browser bundle and must never hold
secrets. Server-only values (API base URL, Cognito and AWS resource identifiers) are read by route handlers. Setting a
value never marks an integration as connected; only a passing health check would.

## Documentation

| Document | Contents |
|---|---|
| [docs/LIVE_INTEGRATION.md](docs/LIVE_INTEGRATION.md) | **What is deployed and connected**: AWS inventory, Cognito flow, role matrix, route mapping, assistant safety, verification status, hosting |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Structure, data flow, demo vs live, security model, design decisions |
| [docs/BACKEND_BLUEPRINT.md](docs/BACKEND_BLUEPRINT.md) | Full system architecture, AWS connectivity plan, what the backend must implement and what it needs |
| [docs/API_CONTRACTS.md](docs/API_CONTRACTS.md) | Every endpoint, request/response, errors, idempotency |
| [docs/DEMO_DATA_CATALOG.md](docs/DEMO_DATA_CATALOG.md) | Demo shipments, cases, contacts and scenarios |
| [docs/AWS_INTEGRATION_REQUIREMENTS.md](docs/AWS_INTEGRATION_REQUIREMENTS.md) | What to create, configure and supply in AWS |
| [docs/AWS_INTEGRATION_ROADMAP.md](docs/AWS_INTEGRATION_ROADMAP.md) | Order of integration, with verification steps |
| [docs/PROJECT_INFORMATION_NEEDED.md](docs/PROJECT_INFORMATION_NEEDED.md) | Business, operational and content decisions still needed |
| [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md) | Migration inventory and feature tracker |
| [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md) | Latest type check, lint, test and build results |
| [backend/README.md](backend/README.md) | Earlier CDK design, **never deployed** and superseded by the deployed backend (kept for reference; guarded against the live account) |

## Tech stack

Next.js 16 (App Router) · React 19 · TypeScript 5.9 (strict) · TanStack Query 5 · Zustand 5 · React Hook Form 7 ·
Zod 4 · Vitest 5 + Testing Library · Playwright 1.64 + axe-core · ESLint 9 · Prettier 3.

Styling uses the prototype's global CSS and design tokens unchanged (`src/styles/`), plus a small additions file.
Tailwind CSS is not used: its base reset would change the migrated look, and the prototype's class vocabulary already
covers every screen.
