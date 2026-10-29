# Architecture

## Overview

```
Browser (React client components, TanStack Query, Zustand)
   │  fetch /api/v1/*  (same origin, CSRF header, request ID, idempotency key, 8 s timeout)
   ▼
Next.js route handler  src/app/api/v1/[...path]/route.ts
   │  match registry → resolve session → Zod-validate → call backend → JSON envelope
   ▼
Backend (selected by NEXT_PUBLIC_APP_MODE, no fallback between them)
   ├─ demo:  DemoBackend  src/lib/server/demo/   in-memory data, same permissions, simulated latency/faults
   └─ live:  LiveBackend  src/lib/server/live/   forwards to API Gateway with the user's Cognito token
                                                  (fails with NOT_CONFIGURED / UNAUTHENTICATED until set up)
```

Pages are server components that check the session's permission and then render a client "view" that loads its
data through the API. Business rules live once, in `src/lib/domain`, and are shared by the demo backend, the assistant
and the UI labels. The planned Lambda functions can import the same domain modules.

## Folder structure

```
src/
  app/                       Routes (App Router)
    (customer)/              /, /track/[shipmentId], /support  (customer shell)
    (operations)/ops/        /ops/*  (ops shell; customers get a server-rendered denied state)
    api/v1/[...path]/        The single API entry point (BFF)
    api/demo, api/health     Demo controls (404 outside demo mode) and liveness
    layout.tsx, not-found.tsx, error.tsx, unauthorized/
  components/                UI by feature: ui/, navigation/, tracking/, assistant/, cases/,
                             contact-center/, monitoring/, analytics/, admin/, ops/, support/
  hooks/                     useApi (TanStack Query + commands), useAssistant, useNow (shared 1 s ticker)
  stores/                    Zustand: UI state (filters, selections), assistant conversations, toasts
  providers/                 QueryClient and session (demo role) providers
  lib/
    api/                     Endpoint registry, Zod contracts, envelope types, browser client
    auth/                    Session resolution (server), RequirePerm guard
    aws/                     Typed AWS contracts and NOT_CONFIGURED placeholders (no SDK calls)
    configuration/           Public (NEXT_PUBLIC_*) and server-only config
    domain/                  Types, roles, rules, policies, workflows, assistant, guardrails,
                             intents/sentiment, metrics, case state machine, status labels
    server/                  Backend interface, demo backend, live backend, HTTP helpers
    utilities/               Demo clock and Australia/Sydney formatting
    validation/              Form schemas (client-side)
  data/demo/                 Fixtures: shipments, people, cases, contacts, policies, conversations,
                             analytics (seeded 7-day history generator)
  styles/                    tokens.css + prototype.css (verbatim from the prototype) + additions.css
  tests/                     Vitest unit, integration and component tests
e2e/                         Playwright specs, accessibility scan, visual comparison scripts
reference/original.html      The prototype, unchanged (visual source of truth)
```

## Key design decisions

| Decision | Why |
|---|---|
| One endpoint registry for client, route, demo backend, live backend and docs | The prototype already had this idea; it prevents the UI and API drifting apart and makes the live swap a configuration change. |
| Backend-for-frontend in Next.js (`/api/v1`) instead of the browser calling API Gateway | Tokens stay in httpOnly cookies on the server, CSRF is enforced in one place, demo and live share one contract, and the browser never needs AWS details. |
| Demo backend on the server (not in the browser) | Permissions are enforced server-side even in demo, state survives page refresh and is shared by every screen, and deep links like `/ops/cases/C-83921` work after the customer creates the case. |
| Global CSS migrated verbatim, no CSS Modules or Tailwind for existing screens | Visual parity. The prototype's later CSS blocks deliberately override earlier ones; splitting it would change the cascade. New UI uses the same tokens in `additions.css`. |
| Client views fetch after hydration | Time-dependent text (SLA countdowns, "5m ago") can't mismatch between server and browser. The shared `useNow` ticker returns 0 on the server. |
| Case state machine | Every status change goes through `assertTransition`; invalid moves return `CONFLICT`. |
| Explicit provenance | Every command result carries `meta.simulated`. The UI shows **Simulated** or **Confirmed**, and timeouts are shown as "result unknown", never as done. |
| Idempotency keys reused on retry | A retried command after a timeout can't create a second case or booking. |

## Demo data and the clock

`src/lib/server/demo/db.ts` builds the database from the fixtures at first use, fills derived fields (SLA due time,
policy snapshot, next proposed action, customer update deadline) from the workflow rules, and keeps it on `globalThis`
so route handlers and server components share it. **Reset demo data** rebuilds it and restarts the clock.

The clock starts at `DEMO_NOW` (18 Oct 2026 14:41 AEDT) when the server starts and advances in real time. Every API
response carries `meta.now`; the browser re-anchors to it so its timers match the server.

The demo database is per server process. On serverless hosting each instance would have its own copy, which is fine
for a demo but is why live mode uses DynamoDB.

## Security model

| Concern | Implementation |
|---|---|
| Authentication | Demo: role cookie set by the role switcher (no authentication, demo only). Live: Cognito session cookie required; anonymous access only to public tracking routes. |
| Authorisation | Page guard (`RequirePerm`, server) + ops layout (customers never receive console markup) + API permission check per endpoint + business rules in handlers (agents assign only themselves, high-risk approvals need a lead, reopen is lead-only). |
| Ownership and privacy | `getShipment` returns a public view (no street, no customer details, masked signer) unless the caller owns the shipment or is staff. Non-owners must confirm the delivery postcode before changes; 5 wrong attempts are rate-limited. Customer contact details are stored pre-masked. |
| Input | Zod at the API boundary (types, lengths, ID formats, enums), 64 KB body limit, file type/size allow-list, no paths in file names. React escapes all output; the only raw HTML is a constant theme bootstrap script. |
| CSRF | Custom header required on all non-GET requests, plus Origin check. Cookies are SameSite=Lax. |
| Headers | CSP (self + Google Fonts), X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy (`next.config.ts`). |
| AI safety | The assistant proposes at most one action; the customer must approve; tools re-check eligibility and permissions; refunds are never automated; demo guardrails block prompt injection, payment data, other people's data and abuse. |
| Secrets | None in the repo. `NEXT_PUBLIC_*` holds only non-secret values. Server config holds identifiers; credentials come from the hosting role (IAM), never from environment keys. |
| Logging | Structured JSON per request (request ID, endpoint, status, latency, role); never bodies, tokens or personal data. |
| Evidence | Upload authorisation, upload and confirmation are separate steps; files are treated as unsafe until the scan result is CLEAN. |

## Live mode

Set `NEXT_PUBLIC_APP_MODE=live` plus the server-only values in `.env.example`. Sign-in is Amazon Cognito (SRP on the
server, sealed HttpOnly session cookies, refresh in `src/proxy.ts`). The BFF sends the eight customer endpoints to the
deployed API Gateway with the user's ID token (`LiveBackend`, no fallback); staff screens use labelled demonstration
data; customer features without an AWS API return `NOT_CONFIGURED`. Demo controls are disabled. Details and
verification status: [LIVE_INTEGRATION.md](LIVE_INTEGRATION.md).

## Rendering and performance

- All routes are dynamic (they read the session cookie). Pages render the shell on the server; data loads client-side
  through TanStack Query with a 5 s stale time. Commands invalidate all dynamic queries so every open screen reconciles.
- One 1-second interval drives all live timers and stops when nothing is subscribed.
- The animated backdrop is paused on ops screens and disabled with `prefers-reduced-motion`; the pointer highlight is
  throttled to one `requestAnimationFrame` per frame and off on ops screens.
- Charts are small inline SVGs (no chart library).
