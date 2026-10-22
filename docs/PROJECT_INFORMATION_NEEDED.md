# Project information needed (non-AWS)

Business, operational, integration and content decisions still needed before LogiResolve AI can run on real data.
Each item has a **recommended default** you can accept, or replace. Items marked **Approval needed** are assumptions
the demo makes that a responsible person must confirm (they affect customers, money or legal obligations).

## A. Business and logistics

| Item | Why it's needed | Recommended default (current demo behaviour) | Status |
|---|---|---|---|
| Business name and branding | Shown on every screen, emails, IVR | "LogiResolve AI" with the current mark | Confirm |
| Target users and roles | Cognito groups, permissions matrix | Customer, Support Agent, Operations Lead, Admin (Admin page matrix) | Confirm |
| Shipment types | Workflows and SLAs | Parcels only; Express and Standard; no dangerous goods, freight or international | Confirm |
| Carrier integrations | Real scan events and redelivery booking | Own linehaul + 2 partners (demo); need API docs, auth method, event format, webhook vs batch, sandbox | **Needed** |
| Tracking data source | Source of truth for shipments/events | Carrier feeds → `lr-tracking-ingest` → DynamoDB | **Needed** |
| Depot list | Monitoring filters, routing | 8 depots in `src/lib/domain/rules.ts` | Confirm / replace |
| Express and Standard delivery SLAs | Delivery SLA breach | Breach after the expected delivery day (Sydney time) | **Approval needed** |
| Scan-gap thresholds | Exception detection | Express 24 h, Standard 48 h; at risk from 75% | **Approval needed** |
| Case SLAs | SLA countdowns, metrics | P1 8 h, P2 24 h, P3 72 h; due soon under 2 h | **Approval needed** |
| Missing parcel rule | When a delay becomes "missing" | 96 h without a scan, or delivered-not-received after 24 h | **Approval needed** |
| Damaged parcel procedure | Claim lodgement | Report within 48 h with photos; later reports need a claims officer | **Approval needed** |
| Redelivery rules | Booking options | One free redelivery within 5 business days, weekdays only, or depot collection | **Approval needed** |
| Address-change policy | Customer self-service | Once, before out for delivery, applied only after an agent verifies identity | **Approval needed** |
| Investigation procedure | Depot trace steps | Trace at last depot → evidence review → investigations → claims | Confirm |
| Refund and compensation rules | Claims | Never automated; claims officer decides; weather delays not compensated | **Approval needed** |
| Required human approvals | Action risk levels | High risk (Express traces, escalation to investigations, claim lodgement) needs an Operations Lead | **Approval needed** |
| Escalation conditions | Routing to leads | Trace exhausted, refund/claim, repeat contact (3+), out-of-policy requests, customer asks | Confirm |
| Customer identity verification | Privacy | Anonymous: tracking-number public view; changes need delivery postcode; agents verify name + postcode + mobile ending | **Approval needed** |
| Data retention | Storage lifecycle, deletion | Cases 7 years; evidence 2 years; chat/contact transcripts 2 years; assistant memory 30 days; logs 90 days (prod) | **Approval needed** (legal) |

## B. AI and automation

| Item | Why | Recommended default | Status |
|---|---|---|---|
| Approved AI actions | Gateway tool list | Read shipment/events/cases; propose investigation, redelivery, address change request, damage report, handoff | **Approval needed** |
| Actions requiring approval | Safety | Every state-changing action needs the customer's explicit click; staff actions are never exposed to the agent | Confirm |
| Knowledge base documents | Grounded answers and citations | Exceptions Policy, Claims Policy, Delivery Policy, Service Charter, Privacy Standard — the demo texts are placeholders and must be replaced with approved documents | **Needed** |
| Policy ownership and versioning | Citations stay accurate | Policy owner per family; version + effective date metadata | **Needed** |
| Model preference | Cost, quality, data residency | Claude Sonnet-class for the assistant, Haiku-class for classification; Australian data residency where available | Decide |
| Languages | Locales | English (Australia) only | Confirm |
| Memory retention | Privacy | Short-term only, 30 days, no long-term profile | **Approval needed** |
| Escalation triggers | Handoffs | Refund requests, guardrail blocks, low confidence (<60%), negative sentiment on repeat contact, customer asks | Confirm |
| Confidence presentation | Trust | Show policy and facts, not numeric confidence, to customers; staff see intent confidence | Confirm |
| Usage limits and budget | Cost control | 20 messages per session, 5 per minute per user; monthly Bedrock budget alert | **Needed** (budget) |
| Evaluation scenarios | Acceptance | The 10 scenarios in `src/data/demo/conversations.ts` + red-team set; pass rate ≥ 95% on outcome class | Approve |

## C. Customer service

| Item | Why | Recommended default | Status |
|---|---|---|---|
| Contact-centre hours | Connect hours, UI text | 8am–8pm Australia/Sydney, 7 days (shown in the UI today) | **Approval needed** |
| Phone numbers | Voice channel | One Australian 1800 or local number; regulatory documents required | **Needed** |
| Channels | Scope | Voice + chat; email/SMS outbound notifications only | Confirm |
| Queues | Routing | Parcel Support Voice, Parcel Support Chat, Claims, Depot investigations, Callbacks | Confirm |
| Agent availability rules | Agent state | Available, Busy, Offline; offline agents can't accept | Confirm |
| Support roles and team size | Licences, schedules | 3 agents + 1 lead (demo) | **Needed** |
| Transfer rules | Quick connects | Claims team, Depot investigations, Team lead, Voice queue | Confirm |
| Callback rules | Customer promise | ASAP (~15 min), in 1 hour, next day 9am | Confirm |
| Sentiment escalation | Quality | Supporting signal only; never changes priority automatically | Confirm |
| Call recording | Compliance | Record voice with an IVR announcement; agent can pause for payment details (not taken anyway) | **Approval needed** |
| Customer consent wording | Privacy | Assistant notice in the UI; IVR recording notice; privacy policy link | **Needed** (legal text) |
| Retention and deletion requests | Privacy Act | Process to find and delete a customer's transcripts, memory and evidence | **Needed** |

## D. Product and infrastructure

| Item | Why | Recommended default | Status |
|---|---|---|---|
| Application domain | Certificates, Cognito, Connect origins | e.g. `logiresolve.com.au`, `auth.`, `api.` subdomains | **Needed** |
| GitHub repository | CI/CD, OIDC trust | Private repo; `main` deploys to staging, tagged releases to production | **Needed** |
| Environments | Isolation | dev, staging, production (separate AWS accounts) | Confirm |
| Hosting choice | SSR runtime | Amplify Hosting if it supports Next 16; else OpenNext/ECS (see roadmap) | Decide |
| Expected usage | Sizing, quotas, cost | Portfolio scale: <1,000 tracking views/day, <100 assistant sessions/day, <10 agents | **Needed** |
| Target availability | Architecture | 99.5% (single region, multi-AZ managed services) | Confirm |
| Monthly AWS budget | Alerts, model choice | Set per environment (e.g. dev A$50, prod A$300) | **Needed** |
| Monitoring requirements | Alarms | Thresholds in AWS requirements §N | Confirm |
| Data residency | Region | Australia only (ap-southeast-2; AU inference profiles) | **Approval needed** |
| Privacy and compliance | Obligations | Australian Privacy Principles, Notifiable Data Breaches scheme; PCI out of scope (no card data) | **Approval needed** |
| Backup and DR | Recovery | DynamoDB PITR 35 days + daily AWS Backup; RPO 24 h / RTO 8 h | **Approval needed** |
| Incident contacts | Response | Named owner, on-call rota, escalation path | **Needed** |
| Rollback | Safety | Amplify/ECS previous deployment; CDK stack rollback; feature flag to force demo/maintenance banner | Confirm |

## E. Design and content

| Item | Why | Recommended default | Status |
|---|---|---|---|
| Final logo assets | Brand | Current SVG mark and wordmark (original drawings) | Confirm or supply |
| Brand guidelines | Consistency | Current navy/blue tokens in `src/styles/tokens.css` | Confirm |
| Missing UI content | Completeness | Sign-in screens, account page, notification preferences (not in the prototype) | **Needed** for live |
| Error-message wording | Tone | Current plain-English messages | Review |
| Notification templates | Emails/SMS | Case opened, update, redelivery booked, address updated, claim lodged, case resolved | **Needed** |
| Privacy policy | Legal | Link from the assistant notice and footer | **Needed** (legal) |
| Terms of service | Legal | Link in footer | **Needed** (legal) |
| Customer help content | Self-service | FAQ for each support topic | **Needed** |
| Accessibility standard | Compliance | WCAG 2.2 AA target (automated WCAG 2.1 AA checks pass today) | Confirm |
| Additional languages | Reach | None initially | Confirm |
