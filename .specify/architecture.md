# OpenLoyalty Solution Architecture

This diagram describes the **implemented local reference demo**, not a production deployment. It reflects the NestJS API, Next.js web app, Keycloak demo realm, PostgreSQL, Redis/BullMQ, and worker currently in the repository.

## Component and trust-boundary view

```mermaid
flowchart LR
  subgraph Actors["Users and client systems"]
    Member["Member"]
    Admin["Program administrator"]
    Integration["Integration client"]
    POS["Merchant / POS client"]
  end

  subgraph Local["Local development runtime"]
    subgraph Apps["Node.js workspace processes"]
      Web["Next.js web app<br/>member portal and admin UI"]
      Auth["Auth.js<br/>server-side OIDC session"]
      BFF["Same-origin API proxy"]
      API["NestJS REST API<br/>role and program guards"]
      Domain["Domain services<br/>members · events · ledger<br/>campaigns · rewards · vouchers"]
      Worker["BullMQ worker<br/>outbox consumer and point expiry"]
      Docs["OpenAPI / Swagger"]
    end

    subgraph Services["Docker Compose services"]
      Keycloak["Keycloak 26.2.5<br/>demo profile · imported realm"]
      DB[("PostgreSQL<br/>system of record")]
      Redis[("Redis<br/>BullMQ transport")]
    end
  end

  Member -->|"browser"| Web
  Admin -->|"browser"| Web
  Web --> Auth
  Auth <-->|"OIDC login and callback"| Keycloak
  Web -->|"same-origin session request"| BFF
  BFF -->|"server-side bearer token"| API

  Integration -->|"bearer token + event"| API
  POS -->|"bearer token + voucher code"| API
  API -->|"JWKS / issuer validation"| Keycloak
  API --> Domain
  Domain -->|"Prisma transactions<br/>ledger, idempotency, audit, outbox"| DB
  API --> Docs

  Worker -->|"claim outbox / write inbox<br/>expire due point buckets"| DB
  Worker <-->|"publish and process jobs"| Redis

  Seed["Local seed and demo flow"] -.->|"demo fixtures"| DB
  Seed -.->|"local realm configuration"| Keycloak

  classDef identity fill:#eee7ff,stroke:#7053a3,color:#222
  classDef data fill:#e7f4ea,stroke:#42865a,color:#222
  classDef app fill:#e8f1fb,stroke:#4d78a8,color:#222
  class Keycloak identity
  class DB,Redis data
  class Web,Auth,BFF,API,Domain,Worker,Docs app
```

## Request and data flow

1. Members and program administrators use the Next.js application. Auth.js performs OIDC sign-in with Keycloak and keeps the session server-side; the browser calls the same-origin proxy rather than connecting to the database or calling the API with a token from browser storage.
2. The proxy forwards the access token to the NestJS API. Integration and POS clients call the API directly with bearer tokens. The API validates the issuer, audience, and required identity claims, then enforces role and program scope.
3. API transactions persist loyalty state in PostgreSQL. Event and ledger writes also create durable outbox records in the same database transaction.
4. The worker dispatches outbox records through BullMQ/Redis, records idempotent inbox receipts, and processes due point expirations. PostgreSQL remains authoritative; Redis is not the ledger or balance store.
5. The local seed initializes the demo program, member, campaign, tiers, and reward. The demo flow exercises event earning, gamification qualification and play, reward redemption, POS voucher validation, and ledger checks.

## Current scope boundary

Keycloak is the development-only `start-dev` service from Docker Compose; its imported demo users and credentials are not production identities. Production hosting, database/cache topology, networking, secret management, high availability, backup/recovery, and observability are not defined by this diagram. Those decisions and their release gates remain tracked in [`tasks.md`](./tasks.md); this document must not be used as evidence of production readiness.

## Gamification extension boundary

```mermaid
flowchart LR
  Source["BPCL BU systems<br/>LPG · MAK · UFill"] -->|"validated unique events"| API["NestJS API"]
  Member["Member app"] --> Web["Next.js Rewards Hub"]
  Web -->|"server-side session proxy"| API
  Admin["Program administrator"] --> Web
  API --> Eligibility["Campaign eligibility<br/>segment · window · threshold · overlap"]
  Eligibility --> DB[("PostgreSQL<br/>campaigns · evidence · entitlements")]
  Web -->|"idempotent play request"| API
  API --> Outcome["Server-side weighted outcome<br/>crypto-secure draw"]
  Outcome --> DB
  Outcome --> Ledger["Points ledger<br/>or fulfilment adapter"]
  API --> AdminAPI["Campaign draft · preview<br/>approval · audit"]
  AdminAPI --> DB
  External["Offer/voucher platform<br/>MarTech · analytics"] -. "future owned integrations" .-> Ledger
```

Qualification and outcome selection are backend-only. The first local feature may demonstrate point/no-prize outcomes using an explicitly seeded demo distribution. No BRD sample odds are assumed. Voucher/cashback fulfilment, event-source integration, notifications, and campaign measurement remain external integration gates; see [`gamification-knowledge-base.md`](./gamification-knowledge-base.md).
