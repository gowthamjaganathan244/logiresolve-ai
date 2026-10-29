# LogiResolve AI

**AWS-Powered Logistics Intelligence Platform**

LogiResolve AI is a full-stack logistics application that combines real-time shipment tracking, case management and AI-powered customer support using AWS.

Built as a hands-on cloud and agentic AI portfolio project.

## Features

- **Shipment Tracking** — View shipment status, tracking history and delivery exceptions.
- **AI Assistant** — Get shipment-specific answers powered by Amazon Bedrock AgentCore.
- **Case Management** — Investigate delivery issues, request redelivery and escalate cases.
- **Operations Dashboard** — Monitor shipments, exceptions and case activity.
- **Role-Based Access** — Customer, Support Agent, Operations Lead and Administrator.

## Tech Stack

**Frontend:** Next.js 16, React 19, TypeScript

**AWS:** Amazon Cognito, API Gateway, Lambda, DynamoDB, Bedrock AgentCore, Nova Lite and Knowledge Base

**Testing:** Vitest, Playwright

## Architecture

Customer / Staff → Next.js → API Gateway → AWS Lambda → DynamoDB

AI Assistant → AWS Lambda → Bedrock AgentCore → Amazon Nova Lite

[Architecture Details](docs/ARCHITECTURE.md)

## Run Locally

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open `http://localhost:3000`.

Demo mode is available by default. Live mode requires AWS configuration and Cognito test accounts.

## Project Status

The web-first application is implemented and tested locally, with working AWS integrations. Public hosting is pending.

**Note:** Shipment and case records are synthetic portfolio data processed through real AWS services in live mode. Voice integration and live carrier feeds are outside the current release.

---

**Developed by Gowtham**
