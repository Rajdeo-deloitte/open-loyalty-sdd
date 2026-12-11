# OpenLoyalty OSS — Spec-Driven System Definition

This repository contains the OpenLoyalty specifications and a **runnable local reference demo** built around NestJS, Next.js, PostgreSQL, Redis, Prisma, BullMQ, and a development-only Keycloak realm. The implementation is incomplete against the full product specification and is **not production-ready**.

## Specification files

- [`.specify/constitution.md`](.specify/constitution.md) — binding engineering, security, and domain invariants.
- [`.specify/spec.md`](.specify/spec.md) — normative product behavior, API requirements, non-functional requirements, and acceptance criteria.
- [`.specify/plan.md`](.specify/plan.md) — target architecture and implementation constraints.
- [`.specify/architecture.md`](.specify/architecture.md) — diagram of the current local reference solution and its trust/data flows.
- [`.specify/gamification-knowledge-base.md`](.specify/gamification-knowledge-base.md) — HelloBPCL gamification glossary, decisions, and external integration dependencies.
- [`.specify/operational-sop.md`](.specify/operational-sop.md) — current local-demo SOP for campaign setup, member qualification/play, reward vouchers, API operations, and implementation gaps.
- [`.specify/tasks.md`](.specify/tasks.md) — ordered, testable implementation tasks and completion gates.
- [`.specify/local-development.md`](.specify/local-development.md) — canonical, ordered macOS startup and end-to-end demo procedure.

The constitution takes precedence over the specification, which takes precedence over the plan and task breakdown. If these documents conflict or leave a security-, money-, or data-integrity-critical decision unresolved, stop and request a decision; do not silently invent behavior.

## 1. Continue spec-driven development

There is no code-generation command or SDD tool configured in this repository. To continue implementation with a coding agent:

1. Provide the agent with all files in `.specify/` and this README.
2. Ask it to complete Phase 0, then implement the local-demo scope in Phases 1–6 and the local HelloBPCL increment in Phase 9 one task at a time. Require it to make the local end-to-end demo and its acceptance tests runnable.
3. Require it to update implementation artifacts (including the Prisma schema and migrations) to match the normative requirements. The checked-in schema and APIs currently support the local demo, but have not passed all acceptance, security, or production-readiness gates.
4. Require it to preserve the local OIDC demo profile, API/web/worker startup scripts, demo seed, and end-to-end demo flow described in [`.specify/local-development.md`](.specify/local-development.md).
5. Continue through incomplete tasks and release gates, including Phases 7–8 and the remaining Phase 9 items. Require the agent to run the task's verification gates and report unmet requirements explicitly; do not treat a runnable local demo as production readiness.

Reusable instruction to give the agent:

> Read `README.md` and all files in `.specify/`. Treat the constitution and product spec as binding. Start with Phase 0 of `tasks.md`, inspect the repository, and resolve or ask about required deployment-specific decisions before implementation. Then execute one task at a time, updating implementation, tests, and task status together. Deliver the runnable local demo for Phases 1–6 and the scoped local HelloBPCL increment in Phase 9, including development-only OIDC, demo data, and an automated end-to-end flow. Do not mark a task done without running its acceptance checks. Stop and report blockers rather than inventing security-, tenant-, privacy-, or ledger-critical behavior. Keep the remaining Phase 7–8 release gates and unresolved Phase 9 integrations open until verified. Do not claim production readiness until every release gate passes and the evidence is reported.

The specifications and current local reference implementation do not by themselves prove that the system is secure, compliant, or production-ready. Production readiness depends on complete implementation, the deployment environment, security review, and successful operational testing.

## HelloBPCL Gamification and Rewards Hub

The BRD-driven feature scope is specified in [`.specify/spec.md`](.specify/spec.md) §9, planned in [`.specify/plan.md`](.specify/plan.md) §8, and tracked in [`.specify/tasks.md`](.specify/tasks.md) Phase 9. It extends the existing member portal with campaign-based eligibility and deferred Spin the Wheel/Scratch Card activities; it also adds program-admin campaign configuration and approval.

The local implementation must use explicit campaign-configured outcome weights and backend-only secure selection. The BRD's sample percentages are not defaults. See the [gamification knowledge base](.specify/gamification-knowledge-base.md) for accepted decisions and required BPCL/external integration owners. A successful local demo is not evidence that production campaign approvals, BPCL event sources, offers, messaging, analytics, or legal reviews are complete.

## 2. Start the local demo on macOS

The complete, ordered setup is documented in [`.specify/local-development.md`](.specify/local-development.md). It starts PostgreSQL, Redis, Keycloak, the API, web app, and worker, then runs the automated demo flow.

### Prerequisites

- macOS with Docker Desktop for Mac installed and running.
- Node.js 22 LTS and npm. If you use `nvm`, run `nvm install && nvm use` from the project root.

Install Docker Desktop from [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/) (select the Apple silicon or Intel build for your Mac). Install Node.js 22 LTS from [nodejs.org](https://nodejs.org/) or use your preferred Node version manager.

Check the tools:

```bash
docker --version
docker compose version
node --version
npm --version
```

From the project root, install the workspace and create local environment files once:

```bash
npm ci
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
cp apps/worker/.env.example apps/worker/.env
```

Start the local dependencies and OIDC provider, apply migrations, and seed demo data:

```bash
docker compose --profile demo up -d --wait
npm run db:migrate:dev
npm run db:seed:demo
```

Start the API, web app, and worker in one terminal:

```bash
npm run dev
```

In a second terminal, run:

```bash
npm run demo:flow
```

The flow verifies the seeded member and role boundaries, awards points for an order, qualifies and plays a campaign activity with idempotent retry checks, creates and redeems a disposable reward, validates the voucher as a merchant, and checks the ledger. It prints request IDs and outcomes, but not access tokens or passwords.

Open the member portal at `http://localhost:3000/portal`, program administration at `http://localhost:3000/admin`, API documentation at `http://localhost:4000/api/docs`, and Keycloak at `http://localhost:8080`. Use the development-only accounts described in [`.specify/local-development.md`](.specify/local-development.md). Never reuse their credentials or fixture data outside this local demo.

Stop `npm run dev` with Ctrl-C, then stop containers without removing their data:

```bash
docker compose stop
```

## Scope and assumptions

- One installation can host multiple isolated loyalty programs. A program is the tenant boundary for application data.
- The reference stack is NestJS, Next.js, PostgreSQL, Redis, Prisma, and BullMQ.
- Authentication uses an external OIDC-compatible identity provider; the implementation must not build its own password or token service.
- The local demo is development-only. API coverage, automated acceptance tests, operational controls, and production deployment/release gates remain incomplete; see [`.specify/tasks.md`](.specify/tasks.md).
- The requirements define a secure production baseline, not a claim of certification against any jurisdiction-specific privacy, payments, or security regulation. Operators must complete applicable legal and compliance reviews.
