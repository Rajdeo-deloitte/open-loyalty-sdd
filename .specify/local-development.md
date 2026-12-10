# Local Development and Demo Startup Specification

This document defines the ordered macOS startup flow for the OpenLoyalty local reference demo. The current implementation is runnable for the demo journey described below, but it does not yet satisfy all product requirements and must not be treated as production-ready.

## Required local developer experience

The local demo provides:

- Node.js 22 LTS, npm workspaces, `.nvmrc`, and a root lockfile.
- Docker Compose services for PostgreSQL and Redis, plus a `demo` profile containing a local OIDC provider such as Keycloak.
- A root `dev` script that starts the API, web app, and worker together.
- Root scripts: `db:migrate:dev`, `db:seed:demo`, and `demo:flow`.
- Development-only environment examples and demo identities. The demo profile and credentials must never be enabled in production.
- A documented demo account for each required role, with safe local-only credentials. Do not use these credentials outside the disposable development environment.
- A repeatable `demo:flow` that verifies the seeded member enrollment, event earning, campaign qualification, game participation, wallet/ledger update, reward redemption, and POS voucher validation against the running application.

## Prerequisites on macOS

1. Install Docker Desktop for Mac from [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/) and start it. Select the Apple silicon or Intel build that matches the Mac.
2. Install Node.js 22 LTS and npm from [nodejs.org](https://nodejs.org/) or a Node version manager.
3. Open Terminal and change to the project root.
4. Verify the tools:

   ```bash
   docker --version
   docker compose version
   node --version
   npm --version
   ```

If using `nvm`, select the project-pinned runtime:

```bash
nvm install
nvm use
```

## Start sequence

Run each step in order from the project root.

### 1. Install dependencies

```bash
npm ci
```

If dependency installation fails, resolve that error before starting services.

### 2. Create local environment files

Create the local environment files once. Do not overwrite any existing `.env` file:

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
cp apps/worker/.env.example apps/worker/.env
```

These files are ignored by Git. Use only local development values. Do not commit them or put production credentials in them.

### 3. Start local dependencies and the demo identity provider

```bash
docker compose --profile demo up -d --wait
docker compose ps
```

Confirm PostgreSQL, Redis, and the local OIDC provider report healthy. The demo identity provider must be reachable at the issuer URL configured for the API and web app.

### 4. Apply the database schema and seed demo data

```bash
npm run db:migrate:dev
npm run db:seed:demo
```

The seed command creates the demo program, member, tiers, campaign, and reward; it refuses to run when `NODE_ENV=production`. The development-only OIDC users and roles are imported by Keycloak.

### 5. Start the application

```bash
npm run dev
```

Keep this terminal open. The command must start the API, web app, and worker, and clearly report startup failures rather than silently continuing.

### 6. Run the end-to-end demo

Open another terminal at the project root and run:

```bash
npm run demo:flow
```

The command authenticates with local demo accounts and verifies the seeded member, event earning, qualifying a demo campaign, playing an earned activity once, recovering its result, reward redemption, voucher validation, and persisted ledger entries. It creates a new single-use demo reward on each run. It reports request IDs, the non-PII member identifier, awarded points, and outcome; it does not print access tokens or passwords.

### 7. Explore the application

- Member portal: `http://localhost:3000/portal`
- Program administration: `http://localhost:3000/admin`
- API documentation: `http://localhost:4000/api/docs`
- Keycloak console: `http://localhost:8080` (local administrator: `local-admin` / `local-admin-only`).

Use only these local-only demo accounts:

| Role | Username | Password |
|---|---|---|
| Member | `demo-member` | `DemoMember-Only-123!` |
| Program administrator | `demo-admin` | `DemoAdmin-Only-123!` |
| Integration | `demo-integration` | `DemoIntegration-Only-123!` |
| Merchant/POS | `demo-merchant` | `DemoMerchant-Only-123!` |

These are disposable development credentials and must never be reused outside the local demo. Inspect the seeded member's wallet, Rewards Hub activities, campaign progress, outcomes, and ledger in the portal; use the program-admin account to inspect members, campaign segments, gamification campaigns, tiers, rewards, and audit records. The demo flow leaves results in the local database and UI.

## Stop services

1. Stop the API, web app, and worker with `Ctrl-C` in the `npm run dev` terminal.
2. Stop containers while preserving local database contents:

   ```bash
   docker compose stop
   ```

Do not remove Compose volumes to troubleshoot unless you intentionally want to erase local data and have confirmed the exact volume names and impact.

## Troubleshooting

- `docker compose` cannot connect: start Docker Desktop and retry.
- A container is unhealthy: inspect `docker compose ps` and `docker compose logs postgres redis`.
- Migration fails: confirm PostgreSQL is healthy and `DATABASE_URL` matches the local Compose service/credentials.
- Authentication fails: verify Keycloak is healthy and the issuer/client settings match both apps. The imported demo users need their profile fields and role/program claims from the supplied realm export.
- App port is occupied: stop the conflicting local process or use a documented port override; keep browser URLs and OIDC redirect URLs consistent.
- Demo seed or flow refuses to run: confirm the local development profile is active. Never disable the production safety check to bypass this.

## Current scope and known gaps

The local demo exercises campaign-driven qualification, deferred play, backend-selected point/no-prize outcomes, loyalty earning/redemption, and voucher validation. It does not prove that BPCL source events, production audiences and approvals, coupon/cashback fulfilment, messaging, analytics, or legal reviews are complete. Production deployment decisions, privacy retention values, operations/recovery evidence, security review, performance tests, and the general release gates in Phases 7–8 remain separate. Track completion in [`tasks.md`](./tasks.md) and see [`gamification-knowledge-base.md`](./gamification-knowledge-base.md) for external dependencies; do not infer production readiness from a successful demo.
