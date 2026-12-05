I couldn't write `local://research-convex.md`. This session ran in plan mode (read-only) and had no write tool, so the full artifact is below for you to save verbatim. All numbers come from pages I read today (2026-12-05). Anything I didn't confirm is marked [INFERENCE].

**Summary**

Convex (npm `convex` 1.51.1, released 2026-12-02) is a reactive document database: TypeScript queries and mutations run as serializable transactions, and query results are cached and pushed live to clients. **Two facts shape the CMS design:**

1. **Schemas and indexes can't change at runtime.** They are declared in `schema.ts` and only change through `npx convex deploy`.
2. **There is no CDN caching for public reads.** HTTP actions can't be queries, nothing at Convex's edge caches responses, and deployments live in one of four regions.

**Hard limits that break a naive design:**

- Documents: 1 MiB, 1024 top-level fields, 16 levels of nesting.
- Arrays: 8192 elements. Arrays can't be indexed.
- Indexes: 32 per table, 16 fields each.
- Text search: 4 indexes per table, one search field each, equality-only filters, results in relevance order only, at most 1024 results scanned, English-style tokenizer, no typo tolerance. **Each search query is billed against the whole index**, so in a shared deployment every tenant pays for every other tenant's data.
- Per query or mutation: 16 MiB read, 32,000 documents scanned (including ones discarded by `.filter`), 4,096 index ranges, 16,000 documents written, 1 s of user code.
- Concurrency: 16 queries at a time on Free/Starter, 256 on Pro.
- Deployments per team: 40 (Free/Starter), 300 (Pro), unlimited (Business).
- The Management API needs Pro or higher.
- File URLs never expire and can't be revoked except by deleting the file. There are no image transforms.

**Recommended design:**

- **One shared, fixed schema.** Tables for `entries`, per-locale and per-stage variants, and versions. User data goes in a `data` record keyed by stable field IDs and is validated at runtime against the stored model definition.
- **Filtering and sorting on any field.** A denormalized `fieldIndex` table with one index on `(project, model, stage, locale, field, value)`, or a fixed set of generic index "slots". The Aggregate component's `DirectAggregate`, keyed by name and namespace at runtime, gives counts, ranks and offset pagination.
- **Public API.** GraphQL/REST is served from HTTP actions (on Hono). Each request should run as one internal query so it reads a single consistent snapshot. A CDN that we run sits in front on a custom domain (Pro) and is purged by a workpool job on publish.
- **Background work.** Webhooks and scheduled publishing use triggers plus workpool or workflow. Large releases publish by switching one pointer so they stay atomic.
- **Assets.** The R2 component (signed URLs that expire) plus a separate image-transform service.
- **Collaboration.** The prosemirror-sync component (Tiptap/BlockNote), with presence on top.
- **Tenancy.** Shared deployment by default. Enterprise tenants get their own deployment running the same code, provisioned through the Management API.

There is no existing GraphQL layer for Convex: none is documented, and npm search turned up no package.

### Critical Files for Implementation

The working tree is empty, so there are no repo files yet.

- `local://research-convex.md` — save the artifact below here.
- `convex/schema.ts` (to create) — the fixed generic schema, index slots and search index.
- `convex/http.ts` (to create) — the GraphQL/REST content API.
- `convex/convex.config.ts` (to create) — components (aggregate, workpool, workflow, migrations, r2, prosemirror-sync, presence, rate-limiter) and typed env vars.

---

# Convex capabilities & hard limits for a multi-tenant, runtime-modeled headless CMS

_Researched 2026-12-05. Latest: `convex` npm 1.51.1 (2026-12-02), convex-helpers 0.1.138._

## Feature inventory

### Data model / validators (docs.convex.dev/database/types, /database/schemas)

- Documents are JSON-like. Types: Id, Null, Int64 (bigint), Float64, Boolean, String (UTF-8), Bytes, Array, Object, Record. Also `v.commitTs()` (1.43+) and `v.function()` (function handles, 1.49+).
- Validators: `v.optional`, `.optional()` (1.46+), `v.union` (including unions at the top level), `v.literal`, `v.record(keys, values)` (record keys must be ASCII, and string literals aren't allowed as keys), and `v.any()`.
- System fields: `_id` and `_creationTime` (milliseconds, based on when the function started, so not in commit order). Writing `db.vars.commitTs` fills in a strictly increasing commit timestamp in nanoseconds when the mutation commits, and it can be indexed. `ctx.meta.getSnapshotTs()` returns the snapshot timestamp.
- Schema enforcement:
  - Optional. When on, it's checked on every insert/patch/replace and on the first push.
  - `schemaValidation: false` turns it off. `strictTableNameTypes: false` lets code use tables that aren't in the schema, and those tables can be created at runtime just by inserting into them.
  - **Staged validators** (`.staged()`, 1.47+) check a stricter schema in the background before enforcing it.
- Field rules:
  - Top-level names: ASCII letters, digits and `_`, must start with a letter or `_`, ≤64 characters. `_`-prefixed names are reserved.
  - Nested object keys: ≤1024 characters, can't start with `$` or `_`.
- `undefined` isn't a value: patching a field to `undefined` removes it. Sort order is `undefined < null < everything else`.
- Size helpers: `getDocumentSize` and `getConvexSize`.
- System tables: `_scheduled_functions` and `_storage`, read-only through `db.system`, reactive and paginatable.

### Indexes (/database/reading-data/indexes)

- Indexes are defined only in `schema.ts` and are created, backfilled or deleted by `npx convex dev`/`deploy`. **There is no API to create an index at runtime.**
- 32 indexes per table (search indexes count toward this). Up to 16 fields per index, and the implicit trailing `_creationTime` counts toward the 16. Index names ≤64 characters. No `_` fields and no duplicate fields. `by_id` and `by_creation_time` are built in.
- Dot paths into nested fields (`properties.name`) work. In the type signature the first index field accepts any string (`FirstFieldPath extends any`). Indexing inside `v.any()` or `v.record` fields is [INFERENCE: works at runtime].
- Range expressions: zero or more `.eq` on leading fields in order, then one optional lower and one optional upper bound. **No array/element indexes, no unique indexes, no OR.**
- Staged indexes (`{fields, staged:true}`) backfill asynchronously and must be enabled with a later deploy. Since 1.47, deploy asks for confirmation before building a large index.
- Implication: changing a user's model can never add a real index without a code deploy to that deployment.

### Text search (/search/text-search)

- Built on Tantivy. One `searchField` (a string) per index, ≤16 `filterFields`, and filters are equality only. The limits page says 4 search indexes per table.
- Queries: ≤16 terms, ≤8 filters, the last term is matched as a prefix (typeahead). No typo tolerance. Results are always in relevance order (BM25 plus proximity). The index scans at most 1024 results, and `.collect()` throws past 1024.
- SimpleTokenizer (whitespace/punctuation, lowercased, terms ≤32 characters). Works best for English and Latin-script languages, which is weak for CJK. A community component, `convex-improved-search`, offers bigram indexing.
- Results are reactive and transactional, and `.paginate` works.
- Billing: each query counts the full index size (query-GB).
- 1.51.1 notes "text search index exceeds its in-memory limit", so there is an undocumented memory ceiling.

### Vector search (/search/vector-search)

- Only callable from actions, not queries.
- Per table: 4 indexes. Per index: one vector field with 2–4096 dimensions and ≤16 filter fields. Per query: ≤64 filters (equality or OR), limit 1–256 (default 10). Cosine similarity, approximate nearest neighbour, staged option. Returns `_id` and `_score` only.

### Functions & transactions (/production/state/limits, /database/advanced/occ)

- **Queries:** deterministic, cached and reactive, can't call `fetch`.
- **Mutations:** serializable OCC transactions that are retried automatically.
- **Actions:** side effects, never retried automatically. Convex runtime: 64 MiB memory, 30-minute timeout (the actions page still says 10 minutes). Node runtime: 512 MiB, or 2048 MiB via `node.defaultMemoryMb`, 10-minute timeout, cold starts.
- **Per-transaction limits:**

  | Limit                                                 | Value                            |
  | ----------------------------------------------------- | -------------------------------- |
  | Data read                                             | 16 MiB                           |
  | Documents scanned (including ones `.filter` discards) | 32,000                           |
  | Index ranges / `db.get` calls                         | 4,096                            |
  | Data written                                          | 16 MiB                           |
  | Documents written                                     | 16,000                           |
  | User code time (DB time not counted)                  | 1 s                              |
  | Return value                                          | 16 MiB                           |
  | Files read / stored per mutation                      | 10 files, 16 MiB total, each way |
  | Concurrent I/O per function                           | 1000                             |

- **Arguments:** 16 MiB (5 MiB for Node actions).
- **Log lines:** 256 per query/mutation, 1024 per action, 32 KiB per line.
- **Headroom tools:** `ctx.meta.getTransactionMetrics()`, `maximumRowsRead`/`maximumBytesRead` in pagination options, a `transactionLimits` option on runQuery/runMutation, and `useStaleSnapshot` (1.42).
- **Pagination:** cursor-based `.paginate`, page sizes shift reactively, and a cursor is tied to its exact query. `.take`, `.first`, `.unique`. `usePaginatedQuery`. There's no OFFSET (use the Aggregate component).
- **Code size:** 230 MB per deployment.
- **Values:** arrays ≤8192 elements, objects ≤1024 fields, nesting ≤64 (documents ≤16).

### Concurrency by deployment class (limits page)

- S16 (Free/Starter): 16 queries, 16 mutations, 64 actions/HTTP actions, 8 scheduled jobs, 1,000 sessions, 4 MiB mutation write throughput.
- S256 (Pro): 256 / 256 / 512 / 256 scheduled, 10k sessions, 8 MiB.
- D1024 / D2048 (Business/Enterprise, dedicated): 1024/2048 queries, 100k/200k sessions, 32/64 MiB, 4/8 TB max dataset, 99.95% SLA.

### Realtime & clients (/realtime, /client/tanstack/*)

- Every `useQuery` is a WebSocket subscription. All subscriptions update together at the same logical timestamp. Optimistic updates via `OptimisticLocalStore`.
- **Re-sends whole results; no diffs** ("Only send me what changed → nothing built in").
- `@convex-dev/react-query` (beta): `convexQuery`, `ConvexQueryClient`, and `gcTime` keeps subscriptions alive (5 min default).
- TanStack Start: SSR via `useSuspenseQuery` with live resumption on the client, loaders running `queryClient.query({...convexQuery, staleTime:"static"})`, and a consistent query timestamp during SSR. Needs react-query ≥5.102. Auth guides exist for Clerk and WorkOS.
- Other clients: Svelte (with SvelteKit SSR), Vue, Python, Rust, Swift, Kotlin, and an HTTP API.

### HTTP surface (/functions/http-actions, /http-api, /public-deployment-api)

- **HTTP actions** at `*.convex.site`:
  - Fetch `Request`→`Response`, path or pathPrefix routing, app `httpPrefix`, components mount their own routes, Hono via convex-helpers, CORS helper.
  - No request-size limit except multipart (20 MiB). Responses ≤100 MiB, with streaming via `ReadableStream`. 64 MiB memory.
  - Not retried. **No argument validation.** **Can't be a query**: they call `ctx.runQuery`, and per Discord this shows as two function calls in usage. Staff call query-backed HTTP handlers with CDN-style caching "down the road".
- **Built-in HTTP API** at `*.convex.cloud`:
  - Endpoints: `POST /api/query|mutation|action`, `/api/run/{fn}`, **`GET /api/query?path&args`**, `/api/query_at_ts`, a latest-timestamp endpoint, and batch queries. JSON format only.
  - OpenAPI spec generation (beta) via `npx convex-helpers open-api-spec`.
- **GraphQL:** nothing official, no community package on npm, and Ask Convex returned nothing relevant.

### Scheduling / durable work (/scheduling/*)

- `runAfter`/`runAt` from mutations commit atomically with the mutation, and scheduled mutations run exactly once.
- Limits: ≤1000 functions scheduled per mutation, ≤1,000,000 outstanding, 4 MiB arguments per job (the docs say 8 MB/16 MiB in total). Results stay in `_scheduled_functions` for 7 days.
- Auth isn't propagated into scheduled functions, and 1.50+ forbids a function cancelling itself.
- Static crons live in `crons.ts`. Crons defined at runtime need the `@convex-dev/crons` component. Hourly crons can stagger automatically (1.43).

### File storage (/file-storage/*)

- Upload URLs: valid 1 hour, no file-size limit, but the POST times out after 2 minutes. Upload through HTTP actions (multipart ≤20 MiB).
- `storage.store`/`get` work in actions and, since 1.48, in mutations (counted toward transaction limits).
- `getUrl` returns a **permanent bearer URL**. It can only be revoked by deleting the file, and queries can't read file contents.
- `_storage` holds metadata (sha256, size, contentType).
- **No image transforms.**
- Pricing: storage $0.03/GB-month on Pro, egress $0.12/GB.
- Alternatives: the R2 component (signed URLs that expire, multiple buckets, custom keys, React/Svelte upload hooks, metadata kept in Convex). Community components cover S3, Bunny CDN, ConvexFS and UploadThing.

### Data movement & ops

- **Backups:** manual or periodic (periodic needs Pro). Kept 7 days (weekly: 14). Can include files. Restore is destructive and can target other deployments. ZIP of JSONL.
- **CLI:** `npx convex export` and `import`.
- **Streaming:**
  - Data Sync API `/api/v1/data/sync` (Pro): cursor-based CDC, can select columns.
  - Fivetran source (beta, Pro).
  - Airbyte destination (beta, all plans).
  - **S3 Export to Apache Iceberg/Glue** (beta, Pro, near-real-time, keeps every document version).
- **Log streams** (Pro): Axiom, Datadog, PostHog (OTLP), webhook with HMAC signing. Exception reporting via Sentry.
- **Usage limits:** daily/monthly per deployment; the hard threshold disables the deployment.
- **Health & insights:** dashboard pages, `npx convex insights`.
- **History:** a per-deployment audit log of configuration events. A team audit-log API exists. Pro gets the standard audit log; Business gets SIEM integration.

### Environment, deploy & platform (/management-api, /cli, /production/*)

- **Environment variables:** 512 per deployment, 8 KiB per value, 512 KiB total. Typed env declared in `defineApp({env})` (1.39+). Project defaults.
- **Deploy keys:** prod, preview, dev, project and admin, scoped by permission. `npx convex deployment token create`.
- **Preview deployments** (beta): expire after 5 days (14 on Pro). `--preview-name`, `--preview-run` for seeding.
- **Deployments:** `npx convex deployment create` (scriptable, with expiration), 4 regions (us-east-1 standard, others +30%), region can't change after creation.
- **Management API** (`api.convex.dev/v1`, OpenAPI, `@convex-dev/platform`; **Pro+**):
  - Projects and deployments: create/delete/transfer.
  - Access: deploy keys, custom domains, custom roles, team audit log.
  - Configuration: default env vars, deployment classes.
- **Deployment API:** env vars, integrations, usage limits, pause/unpause, canonical URLs, audit events.
- **Pushing code** still uses the CLI from a container (`CONVEX_DEPLOY_KEY=… npx convex deploy`). I found no documented raw HTTP push API.
- **Embeddable dashboard** iframe (it hands out a full admin key). OAuth apps for managing users' own Convex teams.
- **Custom domains** (Pro): can disable the default domains. All traffic goes through Cloudflare (L3/L4 DDoS protection only). A WAF, rate limits or caching mean putting our own Cloudflare zone or Vercel rewrite (HTTP actions only) in front.
- **Team features:** SSO/SAML, SCIM, custom roles (Business), RBAC (all plans).

### Auth (/auth/*)

- **Model:** OIDC/JWT. Built-in support for Clerk, WorkOS AuthKit (B2B, free up to 1M users, auto-provisioning), Auth0, and any custom OIDC or custom JWT provider.
- **Convex Auth** (component, `@convex-dev/auth` 2.1.0): email/password, magic link, OAuth (Apple, Google, GitHub, Discord), username/passkey, SSR helpers. Fewer features than third-party providers.
- **Better Auth component** `@convex-dev/better-auth` 0.13.1: works across frameworks, includes the Better Auth plugin ecosystem.
- **`ctx.auth.signJwt`** (1.48, mutations) has the deployment sign its own JWTs, with a JWKS at `/.well-known/jwks.json`. Useful for preview/share tokens.
- **Authorization:** none built in; you write checks in code. convex-helpers provides row-level security wrappers.

### Self-hosting & license (/self-hosting, github.com/convex/convex-backend)

- Backend written in Rust plus a V8 runtime. Docker image with the dashboard. Storage on SQLite by default, or Postgres 17 / MySQL 8 (Neon, PlanetScale). S3 for files, snapshots, modules and search indexes.
- **One backend instance = one deployment** (instance name → database name).
- Supports "all the free-tier features" of the cloud product.
- License: **FSL-1.1-Apache-2.0**. Each release becomes Apache-2.0 after 2 years. The only restriction is building a product that competes with hosted Convex Cloud, which a CMS doesn't.
- Clients, CLI, helpers and the dashboard are open source.
- Cloud runs on PlanetScale/Vitess with "Conductor" packing many deployments per machine, so idle deployments cost little.

### Components (convex.dev/components; 208 listed, 30 official, as of 2026-12-05)

- Components are sandboxed modules with their own tables, files, scheduler and HTTP routes. One can be installed several times by name. Component mutations are sub-transactions whose errors can be caught.
- **Official components (version):**
  - Data: Aggregate 0.4.0 (named and namespaced B-tree with O(log n) count/sum/min/max/at/indexOf and paginate; `DirectAggregate`; `.trigger()`), Sharded Counter 0.2.4, Migrations 0.3.9, Geospatial 0.2.2 (beta).
  - Durable work: Workpool 0.5.1 (parallelism, retries, onComplete), Workflow 0.5.1 (durable steps, `sleep`, `awaitEvent`; ≤1 MB step data), Action Retrier, Batch Worker, Crons 0.2.4 (cron jobs created at runtime).
  - Caching and limits: Rate Limiter 0.4.3, Action Cache 0.3.2.
  - Collaboration: Presence 0.4.1, Batched Replay, ProseMirror Sync 0.3.0 (OT for Tiptap/BlockNote, debounced snapshots, server-side `transform()`; **no official Yjs/CRDT**).
  - AI: Agent 0.7.11, RAG 0.7.10, Persistent Text Streaming, AI Budget, MCP (alpha).
  - Integrations: Resend, Twilio, Expo Push, Polar, Stripe, LaunchDarkly, R2 0.11.0, Static-Hosting 0.2.2 (serves a Vite SPA from HTTP actions with cache headers for hashed assets).
  - Auth: Convex Auth, Better Auth, WorkOS AuthKit.
- **Community components relevant to a CMS:** Webhook Sender (HMAC, retries), Webhook Receiver, Convex Audit Log, API Keys (hashing, RBAC), Cascading Delete, Timeline (undo/redo checkpoints), Improved Search (CJK), Basic Blog CMS (Tiptap admin), convex-tenants, S3, Bunny, ConvexFS.
- **convex-helpers:**
  - Function wrappers: custom functions (`customQuery`/`customMutation` with `onSuccess`), triggers that run in the same transaction (only fire through wrapped mutations, not dashboard edits or imports), row-level security, sessions.
  - Data access: relationships (`getManyFrom`, `getManyVia`), CRUD helpers, `paginator`/`getPage`, **QueryStreams** (`stream`, `mergedStream` for OR/UNION, `.filterWith`, `.flatMap` for joins, paginate), filter.
  - Validation and specs: zod/zod4, Standard Schema, OpenAPI, TypeScript API generation.
  - HTTP and client: Hono adapter, CORS router, client query cache.

### AI / developer experience

- AI Gateway (announced 2026-09-21): billed through Convex, with usage limits.
- MCP server (`npx convex mcp`), agent plugins for Claude Code, Codex and Cursor.
- Ask Convex API: `GET convex.dev/api/ask?q=`.
- `convex-test`, a local open-source backend for tests, and ESLint/Biome/Oxlint lint rules.
- **Chef has been deprecated**; a successor is pending and the open-source Chef can still be self-run.

### Pricing (convex.dev/pricing; plans revised 2026-04/05)

|                  | Free / Starter    | Pro                            | Business / Enterprise                                                       |
| ---------------- | ----------------- | ------------------------------ | --------------------------------------------------------------------------- |
| Price            | $0, pay as you go | $25 per developer/month        | $2,500/month minimum                                                        |
| Developers       | 1–6               | 1–20                           | 50+                                                                         |
| Deployments      | 40                | 300                            | Unlimited (+ per-deployment fee, waived when idle 30 days)                  |
| Function calls   | 1M included       | 25M included, then $2/M        | —                                                                           |
| Database storage | 0.5 GB            | 50 GB, then $0.20/GB           | —                                                                           |
| DB I/O           | —                 | 50 GB, then $0.20/GB           | —                                                                           |
| File storage     | —                 | 100 GB                         | —                                                                           |
| Egress           | —                 | 50 GB, then $0.12/GB           | —                                                                           |
| Search           | 0.5 GB            | 1 GB at $0.50/GB; 50k query-GB | —                                                                           |
| Action compute   | —                 | 250 GB-h                       | —                                                                           |
| Other            | —                 | —                              | Dedicated D1024/D2048, CPU-time billing, SSO, SIEM audit, SLAs; BYOC "soon" |

- Pro is required for: custom domains, log streams, streaming export/S3 export, periodic backups, the Management API, and HIPAA/SOC 2/BAA.
- Each index is billed as another copy of the table.

## Hard limits that break a naive CMS design

| Limit              | Value                                                                                                                                                           | What breaks                                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Index creation     | deploy-time only (schema.ts)                                                                                                                                    | Real indexes per user model/field; on-the-fly "add a filterable field"                                           |
| Indexes / table    | 32 (search indexes included); 16 fields each                                                                                                                    | One index per (model × field) in a shared table                                                                  |
| Array indexing     | none                                                                                                                                                            | Filtering on tags, multi-references or many-to-many without join rows                                            |
| Docs scanned / tx  | 32,000 (`.filter` included)                                                                                                                                     | Ad-hoc `where` on unindexed JSON fields; `.collect().length` counts                                              |
| Read / write / tx  | 16 MiB read; 16 MiB & 16,000 docs written; 4,096 index ranges                                                                                                   | Publishing a big release in one mutation; deep GraphQL nesting that resolves N×M references                      |
| User-code time     | 1 s per query/mutation                                                                                                                                          | Heavy rich-text or JSON transforms inside queries                                                                |
| Document           | 1 MiB; 1024 top-level fields; nesting 16; arrays 8192                                                                                                           | All locales × all versions in one document; huge rich-text or block arrays; models with >1000 fields stored flat |
| Field names        | ASCII identifiers ≤64 chars; no `_` or `$` prefix; record keys ASCII                                                                                            | Using user display names or non-ASCII API IDs as keys                                                            |
| Text search        | 4 per table, 1 field each, eq-only filters (≤8 per query), relevance order only, 1024-result cap, no typo tolerance, Latin tokenizer, billed on full index size | Global search across all fields and locales; sorting search results; CJK content; shared-deployment search costs |
| Vector search      | actions only; 4 per table; ≤256 results                                                                                                                         | Semantic search directly from reactive queries                                                                   |
| HTTP actions       | not queries; no edge cache; 64 MiB memory; 100 MiB response                                                                                                     | "Cacheable public API" without a CDN of our own                                                                  |
| Regions            | 4 (us-east-1, eu-west-1, ca-central-1, ap-southeast-2); fixed after creation; no read replicas                                                                  | Low-latency global content delivery without a CDN                                                                |
| Concurrency        | S16: 16 queries/16 mutations; S256: 256/256                                                                                                                     | High-traffic tenants sharing one Pro deployment                                                                  |
| Deployments / team | 40 / 300 / unlimited                                                                                                                                            | One deployment per tenant on Free/Pro beyond those counts                                                        |
| Management API     | Pro+                                                                                                                                                            | Provisioning tenants programmatically on lower plans                                                             |
| File URLs          | permanent bearer URLs, revoked only by deleting the file; no transforms; ≤100 MiB through HTTP actions                                                          | Private/draft assets, expiring links, responsive images                                                          |
| Scheduler          | 1000 jobs per mutation; 1M outstanding; 4 MiB args; actions not retried                                                                                         | Fanning out webhooks for large releases straight from one mutation                                               |
| Env vars           | 512 per deployment, 8 KiB each                                                                                                                                  | Storing per-tenant secrets as env vars in a shared deployment                                                    |
| Workflow           | ≤1 MB step data                                                                                                                                                 | Carrying release payloads through workflow state                                                                 |
| Triggers           | only fire through wrapped mutations (not dashboard edits or `npx convex import`)                                                                                | Relying on triggers to keep derived indexes, webhooks and history consistent during imports                      |

## Design implications for a CMS

### 1. Storing user-defined content types → one fixed generic schema, no per-project codegen

- **Codegen per project** would mean a deployment per project and a CLI deploy (typecheck, push, index backfill that blocks or must be staged) on every model edit. It's also capped by deployment counts and limited to 32 indexes per table. Too slow and fragile for editing models in the UI.
- **Use a fixed, shared schema instead:**
  - `models` holds the field definitions: stable `fieldId`, `apiId`, type, validations, localized flag, index slot.
  - `entries`: `{projectId, environmentId, modelId, createdBy, …}`.
  - `entryVariants`: one document per (entry, locale, stage) holding `data: v.record(v.string(), v.any())`, keyed by **stable field IDs** so renaming an apiId costs nothing.
  - `entryVersions`: append-only snapshots or patches.
- **Validation happens at runtime.** Build the validators from the model definition in a custom mutation wrapper (zod4 or hand-built), because the schema itself can't express user models.
- Index everything by tenant first, e.g. `[projectId, environmentId, modelId, stage, locale, …]`.
- Content API IDs stay user-facing. Map them through `models` and never use them as raw Convex field names.

### 2. Filtering and sorting on arbitrary user fields

Options, combined:

1. **Generic index slots on `entryVariants`.** Fields `k0…kN` of mixed type plus about 20–24 indexes, each `[projectId, environmentId, modelId, stage, locale, kI]`. Each model assigns up to N "filterable/sortable" fields to slots. Mixed-type values are fine because a slot holds one type within a single model. Changing a slot assignment means a backfill with Migrations/Workpool. The cap is about 24 indexed fields per model, which is a product limit to expose.
2. **A denormalized `fieldIndex` table.** One row per (variant, indexed field, value): `{projectId, envId, modelId, stage, locale, fieldId, value, entryId}`, with one index over all of them (≤16 fields total). This gives effectively unlimited indexed fields per model and handles multi-value fields (one row per element). The cost is write amplification: keep indexed fields per entry roughly ≤100, given the 16,000-document write cap, and do backfills asynchronously.
   - AND queries: start from the most selective index and `.filterWith` the rest, bounded by `maximumRowsRead`.
   - OR / IN queries: `mergedStream`.
   - Joins: `flatMap`.
   - Sort by field X with a filter on Y: paginate the X index and filter on Y, with bounded reads, returning a partial page plus a cursor.
3. **Aggregate component (`DirectAggregate`).** Names and namespaces are chosen at runtime (e.g. namespace `${project}:${model}:${stage}:${locale}:${field}`). Gives `count`, `at(offset)` for page-N pagination, `indexOf`, min/max and `paginate`. Use it for totals and offset pagination; keep it in sync with triggers.
4. **Text search.** One `searchIndex` on `entryVariants.searchText`, which is a concatenation of the searchable fields, filtered on `[projectId, environmentId, modelId, stage, locale]`. Because billing counts the whole index on every query, in a shared deployment **every tenant's search is billed against all tenants' text**. For heavier or multilingual search, or typo tolerance and facets, push changes from Workpool to Typesense, Meilisearch or Algolia, or give big tenants their own deployment.
5. **Never `.filter()` an unbounded range.** Reject API queries that can't be served from an index prefix, or cap them with `maximumRowsRead` and return `pageInfo` that admits the page may be incomplete.

### 3. A public, cacheable GraphQL/REST content API

- **Endpoint.** HTTP actions (on Hono) at a custom domain (Pro) under `/graphql`, `/rest/…`, behind **a CDN we run** (our own Cloudflare zone or a Worker). Convex itself only provides DDoS protection.
- **Execution.**
  - Parse and validate GraphQL in the HTTP action. graphql-js is pure JavaScript, so [INFERENCE: it runs in the V8 runtime].
  - Then execute the **whole operation inside one `internalQuery`**, one `ctx.runQuery`, with resolvers reading `ctx.db`. That gives one consistent snapshot and one Convex query-cache entry per (document, variables, token scope). Several `runQuery` calls would each be a separate transaction and a separate function call.
  - Enforce a complexity budget derived from the per-query limits (16 MiB, 32k docs, 4,096 index ranges, 1 s) and paginate references.
- **Caching.**
  - Return `Cache-Control: s-maxage` and `stale-while-revalidate`, `ETag` = hash of the result or the latest relevant `commitTs`, and surrogate keys (project/model/entry).
  - On publish, a trigger enqueues a Workpool action that purges the CDN by tag.
  - Drafts and preview send `Cache-Control: private, no-store` and authenticate with Convex-signed JWTs (`ctx.auth.signJwt`, JWKS) or hashed API keys stored in a table.
- **Alternatives.**
  - `GET {deployment}.convex.cloud/api/query?path&args` is cacheable behind our own proxy and doesn't need a custom HTTP action. `query_at_ts` gives snapshot-pinned reads.
  - Realtime consumers use the Convex WebSocket client directly; there's no GraphQL subscription transport. HTTP actions can stream SSE, but that holds an action open.
  - Webhooks plus static-site regeneration for Jamstack consumers.
- **Billing.** Each HTTP request is at least 2 function calls (the HTTP action plus `runQuery`, per the Discord report). CDN hit ratio drives cost.

### 4. Localization & versioning within 1 MiB

- One document per (entry × locale × stage). Fields that aren't localized are copied into each locale's document or kept in a separate locale-neutral document.
- History lives in `entryVersions` with retention policies.
- Large rich text or block content goes into its own documents (chunked) or file storage, referenced by ID. Watch the 8192-element array cap for block lists.
- Collaborative rich text keeps its steps and snapshots inside the ProseMirror Sync component. A published snapshot is copied into the variant document on publish.
- Index commit order with a `commitTs` field (`updatedAt: db.vars.commitTs`) to get gap-free "changed since" feeds for syncing, webhooks and the CDN.

### 5. Publishing, scheduling, releases

- Scheduled publish/unpublish: `ctx.scheduler.runAt`, created atomically with the edit. Recurring jobs that users define use the Crons component.
- **Releases larger than about 16k writes or 16 MiB can't publish in one transaction.** Two options:
  - **Release pointer:** stage the content under a `releaseId`, and readers resolve `published = latest release ≤ now`. Flip one document so the release goes live atomically.
  - **Workflow component:** publish in batches, giving up atomicity.

### 6. Assets

- Built-in storage works for small or medium private-by-obscurity assets.
- Recommended setup:
  - **R2 component** for originals, with signed URLs that expire for drafts.
  - Cloudflare Images, imgproxy or a Worker for transforms (resize, format, focal point).
  - Metadata (dimensions, blurhash, EXIF, alt text per locale) in Convex, computed in Node actions (sharp, up to 2048 MiB).
- Uploads: upload URLs (2-minute POST timeout) or direct presigned PUTs to R2.

### 7. Webhooks & extensibility

- convex-helpers triggers on the wrapped mutations feed the Workpool (`enqueueAction`, retries with backoff, `onComplete` to record delivery status) or the community Webhook Sender component (HMAC).
- Mutation scheduling is exactly-once; actions run at most once, so make deliveries idempotent with delivery IDs.
- Throttle per tenant with the Rate Limiter.
- Inbound webhooks and app callbacks go to HTTP routes. Components can mount their own `httpPrefix`.
- UI extension and app manifests are entirely application-level; Convex offers nothing here.

### 8. Realtime collaborative editing

- Reactive queries give live entry lists, field locks and comments without polling.
- Presence component for who's editing, with cursors through Batched Replay.
- ProseMirror Sync handles rich-text co-editing with OT (Tiptap/BlockNote) and server-side transforms for AI edits.
- For structured fields: field-level patches in mutations plus optimistic updates, with OCC retries handling conflicts.
- TanStack Start: server-render admin pages and resume live subscriptions on the client.

### 9. Multi-tenancy isolation

| Option                                                | Pros                                                                                                                                 | Cons                                                                                                                                                                                                                                                                                                |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Shared deployment, `projectId`-prefixed**           | Cheap. Model edits are instant. One codebase and one deploy.                                                                         | Noisy neighbours (S256: 256 concurrent queries and mutations, 10k sessions, shared write throughput). Search billed on the shared index. Isolation enforced only in code (RLS wrappers / custom functions). One region for everyone. Backups, restores and exports are all-or-nothing.              |
| **Deployment per tenant** (same code, generic schema) | Strong data isolation; per-tenant region, class, usage limits, backups, S3 export, custom domain; dedicated D-class for big tenants. | Management API needs Pro+. Deploy keys and a CLI-in-container push to N deployments on every code release (schema changes roll out N times). 300 cap on Pro. Per-deployment fees on Business (waived when idle). Cross-tenant features (billing, admin) need a separate "control-plane" deployment. |
| **Self-hosted**                                       | One instance per tenant with SQLite/Postgres. FSL allows it for a CMS.                                                               | Supports free-tier features only. We operate everything.                                                                                                                                                                                                                                            |

**Recommendation:** a shared deployment for Free/Pro tenants and a dedicated deployment per Enterprise tenant, with both running the identical generic schema. Add a control-plane deployment for accounts, billing and routing (tenant → deployment URL). Expose a per-model indexed-field quota that matches the slot or `fieldIndex` design.

## Standout / differentiating features

- **Strengths:**
  - Transactions are serializable with automatic OCC retries.
  - Query results are cached and live; clients see consistent timestamps.
  - TypeScript runs end to end, and components are transactional.
  - Durable scheduling and workflows come built in.
  - Staged indexes and staged validators allow zero-downtime schema changes.
  - CDC/Iceberg export.
  - Platform API for provisioning large numbers of deployments.
  - Integrates with TanStack Start SSR.
  - Open-source backend with self-hosting.
- **Gaps and complaints:**
  - No runtime indexes, array indexes, unique constraints, OR queries or OFFSET.
  - Weak text search: one field, no typo tolerance, Latin-centric, results only in relevance order, query cost scales with index size.
  - HTTP actions can't be queries and nothing caches them at the edge; billing doubles up per the Discord report, and support didn't answer.
  - No built-in authorization framework ("on our radar").
  - Single-region deployments.
  - File URLs can't be revoked and there are no image transforms.
  - Many integrations are still beta or experimental: React Query adapter, preview deployments, S3 export, Fivetran/Airbyte, OpenAPI.
  - Chef deprecated.
  - Docs are inconsistent: actions page says 10 min vs 30 min on the limits page; scheduler total args 8 MB vs 16 MiB.

## Sources

- https://docs.convex.dev/production/state/limits
- https://docs.convex.dev/database/schemas
- https://docs.convex.dev/database/types
- https://docs.convex.dev/database/reading-data/indexes/
- https://docs.convex.dev/search/text-search
- https://docs.convex.dev/search/vector-search
- https://docs.convex.dev/database/advanced/occ
- https://docs.convex.dev/database/advanced/commit-timestamp
- https://docs.convex.dev/database/advanced/system-tables
- https://docs.convex.dev/database/pagination
- https://docs.convex.dev/database/writing-data
- https://docs.convex.dev/functions/query-functions
- https://docs.convex.dev/functions/actions
- https://docs.convex.dev/functions/http-actions
- https://docs.convex.dev/http-api
- https://docs.convex.dev/public-deployment-api/public-query-get
- https://docs.convex.dev/public-deployment-api/public-query-at-ts-post
- https://docs.convex.dev/client/open-api
- https://docs.convex.dev/scheduling/scheduled-functions
- https://docs.convex.dev/file-storage/overview
- https://docs.convex.dev/file-storage/upload-files
- https://docs.convex.dev/file-storage/serve-files
- https://docs.convex.dev/realtime
- https://docs.convex.dev/client/tanstack/tanstack-start
- https://docs.convex.dev/client/tanstack/tanstack-query
- https://docs.convex.dev/components/understanding
- https://docs.convex.dev/components/using
- https://docs.convex.dev/config/convex.config.ts
- https://docs.convex.dev/recipes/what-to-use-when
- https://docs.convex.dev/auth/overview
- https://docs.convex.dev/self-hosting
- https://github.com/convex/convex-backend/blob/main/self-hosted/README.md
- https://github.com/convex/convex-backend/blob/main/self-hosted/advanced/postgres_or_mysql.md
- https://docs.convex.dev/platform-apis/overview
- https://docs.convex.dev/platform-apis/embedded-dashboard
- https://docs.convex.dev/management-api/overview
- https://docs.convex.dev/management-api/create-deployment
- https://docs.convex.dev/deployment-platform-api
- https://docs.convex.dev/deployment-api/data-sync
- https://docs.convex.dev/cli/deploy-key-types
- https://docs.convex.dev/production/multiple-deployments
- https://docs.convex.dev/production/regions
- https://docs.convex.dev/production/custom-domains
- https://docs.convex.dev/production/abuse-protection
- https://docs.convex.dev/production/usage-limits
- https://docs.convex.dev/production/state
- https://docs.convex.dev/production/integrations/streaming-import-export
- https://docs.convex.dev/production/integrations/s3-export
- https://docs.convex.dev/production/integrations/log-streams
- https://docs.convex.dev/database/backup-restore
- https://docs.convex.dev/chef/migration-guide
- https://www.convex.dev/pricing
- https://www.convex.dev/components/llms.txt
- https://www.convex.dev/components/get-convex-llms.txt
- https://www.convex.dev/components/aggregate/aggregate.md
- https://www.convex.dev/components/cloudflare-r2/cloudflare-r2.md
- https://www.convex.dev/components/prosemirror-sync/prosemirror-sync.md
- https://www.convex.dev/components/workpool/workpool.md
- https://github.com/get-convex/convex-helpers/blob/main/README.md
- https://github.com/convex/convex-backend/blob/main/npm-packages/convex/CHANGELOG.md
- https://news.convex.dev/enterprise-launch/
- https://news.convex.dev/introducing-convex-ai-gateway/
- https://news.convex.dev/convex-open-source-recap-2025/
- https://stack.convex.dev/what-actually-happens-when-you-push-to-convex
- https://stack.convex.dev/tables-convex-modules-rest-apis
- https://stack.convex.dev/dynamic-query-builders
- https://discord.com/channels/1019350475847499849/1495056490212626492 (HTTP actions as queries / caching, via convex.dev/api/ask)
- https://registry.npmjs.org/-/v1/search?text=convex%20graphql
