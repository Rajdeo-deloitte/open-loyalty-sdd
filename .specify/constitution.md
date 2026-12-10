# Project Constitution: OpenLoyalty OSS

These rules are mandatory for every generated or handwritten component. The product specification is normative for behavior; this constitution is normative for safety and engineering constraints. If either conflicts with the plan or a task, stop and resolve the conflict before implementation.

## 1. Architecture and boundaries

- The reference implementation is a TypeScript monorepo with a NestJS API, Next.js App Router web app, PostgreSQL, Prisma, Redis, and BullMQ. Keep the web app as an API client; it must never access the database directly.
- Expose versioned JSON REST APIs under `/api/v1`. Generate and publish an OpenAPI document from the API contract.
- Run asynchronous work in independently scalable workers. A worker must be safe to retry and must not apply a business effect twice.
- Keep domain rules in application/domain services, not controllers, UI code, or database triggers alone. Enforce critical invariants in both application logic and database constraints where practical.
- Configuration and secrets come from the deployment environment or a secret manager. Never commit production credentials, use example credentials outside local development, or log secrets.

## 2. Tenant isolation and authorization

- `Program` is the tenant boundary. Every program-owned record and every query, write, job, cache key, idempotency record, and object-storage key must be scoped to a verified `programId`.
- Derive the caller's program scope and permissions from validated identity and server-side authorization data. Never trust a client-supplied `programId`, `memberId`, or role as proof of access.
- Enforce authorization on every API operation, including background jobs and object-level reads. Deny by default; return no cross-program existence information.
- Use an external OIDC-compatible identity provider. Validate issuer, audience, signature, expiry, and required claims. Support the roles and least-privilege rules specified in `spec.md`.
- Merchant/POS credentials must be restricted to their assigned program and voucher operations. Integration credentials must be revocable, scoped, and stored as one-way hashes when locally managed.

## 3. Ledger and balance integrity

- Point balances are integer points. Never use floating point for points or currency calculations. Use decimal arithmetic for monetary input and explicitly defined rounding.
- The ledger is append-only. A correction is a new compensating entry with actor, reason, and correlation to the corrected operation; never update or delete a posted business entry.
- Every wallet mutation, associated ledger entries, bucket consumption, inventory mutation where applicable, and idempotency outcome commit atomically in PostgreSQL. Roll back the complete operation on any failure.
- Lock the wallet row (or use an equivalently proven serialization strategy) before checking and changing a balance. Concurrent spends must not overspend.
- The wallet's materialized balance must equal the sum of its effective ledger entries. Provide a reconciliation process that detects discrepancies and raises an operational alert; it must not silently rewrite history.
- Earned point buckets retain their own expiry and remaining amounts. Burns consume eligible buckets by earliest expiry first, with deterministic tie-breaking. Expiration and burn must serialize against one another.

## 4. Idempotency and asynchronous processing

- Every externally retriable state-changing operation requires an idempotency key. Scope uniqueness by program, authenticated principal/integration, and operation; bind the key to a canonical request hash.
- Persist the final response and business effect in a durable transaction. Replays with the same key and request return the original result; reuse with a different request returns a conflict. Concurrent in-flight duplicates must not execute twice.
- Redis may accelerate coordination but is not the source of truth. Correctness must survive Redis loss, restart, or eviction.
- Use a transactional outbox or an equivalently reliable mechanism when a committed database change must enqueue work. Consumers must be idempotent and jobs observable, retryable, and dead-letterable.

## 5. Security, privacy, and reliability

- Apply input validation, output minimization, parameterized database access, CSRF protection where cookie authentication is used, secure CORS policy, request size limits, and rate limits. Do not expose stack traces or internal details to clients.
- Use TLS for external traffic and encrypted storage/backups where supported. Apply least privilege to database, cache, service, and operator identities.
- Avoid storing card payment data, authentication secrets, or unnecessary personal data. Do not include personal data, tokens, voucher secrets, or raw request bodies in logs, metrics, traces, or error messages.
- Record security-sensitive administrative actions in an audit trail containing actor, program, action, target, reason, timestamp, and correlation ID. Audit records are access-controlled and tamper-evident.
- Define and implement backup/restore, migration, health-check, alerting, and incident-response procedures before production. A deployment is not ready until restore and rollback/recovery procedures have been exercised.
- Treat provider outages, database deadlocks, duplicate delivery, clock skew, and partial external failures as expected conditions. Fail visibly and safely; do not return success-shaped fallbacks.

## 6. Required quality gates

- Use strict TypeScript and schema-validated API inputs/outputs.
- Add unit tests for domain rules, integration tests against real PostgreSQL semantics for transaction/locking behavior, and API authorization tests for every role boundary.
- Add concurrency, idempotency, tenant-isolation, migration, and backup/restore verification. A mock-only test is not sufficient evidence for database guarantees.
- Run formatting, lint, type-check, tests, dependency/security scans, and production builds in CI. Protect production releases with reviewed migrations and a rollback/recovery plan.
- Every requirement in `spec.md` must map to implementation and automated verification or be explicitly reported as not implemented. Do not mark a task complete based solely on code generation.
