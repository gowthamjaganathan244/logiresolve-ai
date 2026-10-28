# LogiResolve AI

Logistics customer-operations platform for Australian parcel delivery: shipment tracking, exception
detection, a shipment assistant, a human agent workspace, case management, SLA monitoring and analytics.

This repository is the Next.js migration of the `LogiResolve AI (2).html` prototype (kept unchanged in
[reference/original.html](reference/original.html)). The UI is migrated, not redesigned: the original CSS is used verbatim.

> **Demonstration mode.** Everything runs on fictional demo data and an in-memory backend. No AWS service is
> connected. Every simulated action is labelled **Simulated** in the UI, and the assistant is rule-based, not an AI
> model. See [docs/AWS_INTEGRATION_REQUIREMENTS.md](docs/AWS_INTEGRATION_REQUIREMENTS.md) for what live mode needs.

## Quick start

Requirements: Node.js 20.9+ (tested on 22.20), npm 10+.

```bash
npm install
cp .env.example .env.local      # optional; demo mode is the default
npm run dev                     # http://localhost:3000
```

Production build:

```bash
npm run build
npm start                       # http://localhost:3000
```

## Using the demo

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
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Structure, data flow, demo vs live, security model, design decisions |
| [docs/BACKEND_BLUEPRINT.md](docs/BACKEND_BLUEPRINT.md) | Full system architecture, AWS connectivity plan, what the backend must implement and what it needs |
| [docs/API_CONTRACTS.md](docs/API_CONTRACTS.md) | Every endpoint, request/response, errors, idempotency |
| [docs/DEMO_DATA_CATALOG.md](docs/DEMO_DATA_CATALOG.md) | Demo shipments, cases, contacts and scenarios |
| [docs/AWS_INTEGRATION_REQUIREMENTS.md](docs/AWS_INTEGRATION_REQUIREMENTS.md) | What to create, configure and supply in AWS |
| [docs/AWS_INTEGRATION_ROADMAP.md](docs/AWS_INTEGRATION_ROADMAP.md) | Order of integration, with verification steps |
| [docs/PROJECT_INFORMATION_NEEDED.md](docs/PROJECT_INFORMATION_NEEDED.md) | Business, operational and content decisions still needed |
| [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md) | Migration inventory and feature tracker |
| [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md) | Latest type check, lint, test and build results |
| [backend/README.md](backend/README.md) | AWS dev slice (CDK): what it creates, how to deploy, seed and run contract tests |

## Tech stack

Next.js 16 (App Router) · React 19 · TypeScript 5.9 (strict) · TanStack Query 5 · Zustand 5 · React Hook Form 7 ·
Zod 4 · Vitest 5 + Testing Library · Playwright 1.64 + axe-core · ESLint 9 · Prettier 3.

Styling uses the prototype's global CSS and design tokens unchanged (`src/styles/`), plus a small additions file.
Tailwind CSS is not used: its base reset would change the migrated look, and the prototype's class vocabulary already
covers every screen.
