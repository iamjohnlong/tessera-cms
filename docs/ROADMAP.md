# Tessera Roadmap

Feature IDs refer to [FEATURES.md](./FEATURES.md).

## P0 — Core scaffold (done)

**Includes:**

- Monorepo (pnpm workspaces + catalog, Turborepo): `@tessera/core`, `@tessera/backend`, `@tessera/convex-solid`, `@tessera/ui`, `@tessera/studio`.
- Projects, system roles, environment `main`, locales with fallbacks, DRAFT/PUBLISHED.
- Changeset engine (propose/apply/discard, stale and destructive protection, batched maintenance).
- Entries: create, update, get, list (with indexed filter), publish, unpublish, remove, versions, search.
- Audit log.
- Studio (TanStack Start + Solid, ui-sdk components): sign-in, projects, schema builder (basic), entry list and editor (basic widgets).

**Exit criteria:** `pnpm typecheck && pnpm test` green; manual flow (sign up → model → entry → publish) works.

## P1 — MVP: usable headless CMS (done)

Everything below is built, except email notifications (COL-05 email), which are deferred.

1. **Studio editing:**
   - ED-01..07, ED-14
   - MOD-04, MOD-06, MOD-10, MOD-13
   - Rich text (FT-05), assets (FT-16, AST-01..03)
   - Reference picker, block editor
2. **Collaboration:** presence, comments, notifications (COL-01, 03, 05).
3. **Localization:** L10N-03, 04, 05, 09.
4. **Access and members:**
   - Custom roles, API tokens, public permissions, management permissions, invitations (SEC-02, 05, 06, 07, 11, 12).
   - Audit log UI (SEC-08).
   - Magic link, OAuth and passkeys (SEC-09).
5. **Content APIs:**
   - GraphQL query and mutation API (API-01, 02, 04, 06, 11).
   - REST + OpenAPI (API-05).
   - Management API (API-08), typegen (API-09).
6. **Delivery & integration:** preview URLs, preview tokens, live side-by-side preview (PRV-01..03). Basic webhooks (EXT-03).
7. **AI:** Model Copilot (MOD-11 / AI-01), AI Assist (AI-02), MCP server (AI-04), Studio agent bridge (AI-10).
8. **Schema-as-code and import:** CLI with pull/plan/apply (ENV-04), import/export and importers (ENV-08).
9. **Ops and DX:**
   - Docker Compose self-host, backups (OPS-01, 02).
   - `@tessera/client`, GraphiQL playground, TanStack Start starter, docs site (DX-01..03, DX-05).

**Exit criteria:** a TanStack Start starter site reads published content via GraphQL, and the preview updates live while editing in the Studio.

## P2 — Hygraph parity (and past it)

In progress. Done: the publishing line below (PUB-02, 04, 05, 07; ED-08..12; the dashboard so far covers entries, recent edits, scheduled items, entries waiting for review and app widgets), workflows & governance except RLS (WF-01, 02, 06; SEC-03, 04, 10), the API extensions (API-03, 07, 10, 12, with `_similar`), environments with config-as-code and migrations (ENV-01..03, 05..07), the modeling line (MOD-07, 12, 14, 16, 17; FT-17, 18, 21), remote sources (FED-01..03), caching and the edge Worker (CDN-01..03), assets (AST-04..06), visual editing (PRV-04, 05), AI agents, guardrails, semantic search and budgets (AI-03, 05, 06, 08), external search engines (SRCH-03), extensibility (EXT-01..03, 07; DX-04) and ops and org (OPS-03..05, ORG-03). Left: real-time co-editing, tasks and the activity feed (COL-02, 04, 06), the remaining dashboard widgets (ED-13), variants (PERS-01) and RLS (SEC-13).

- **Modeling:** taxonomies, hierarchies, conditional fields, schema import, schema lint (MOD-07, 12, 14, 16, 17). Remote fields and external references (FT-18, FT-21).
- **Publishing:** custom stages, scheduling, releases, scheduled view, version diff/restore, trash, Content Freeze, find/replace, dashboard (PUB-02, 04, 05, 07; ED-08..13).
- **Workflows & governance:** workflows (WF-01, 02), Brand Kit (WF-06), content and field-level permissions, SSO/SCIM, RLS (SEC-03, 04, 10, 13).
- **API extensions:** API-03, 07, 10, 12.
- **Caching & federation:** CDN caching and the edge Worker (CDN-01..03). Remote sources (FED-01..03).
- **Assets:** AST-04..06.
- **Visual editing:** PRV-04, 05.
- **AI:** content agents with diff review, guardrails, semantic search, AI budgets (AI-03, 05, 06, 08).
- **Search:** external search adapters (SRCH-03).
- **Extensibility:** App Framework, App SDK, webhook transforms, theming (EXT-01..03, 07).
- **Environments:** clone, alias promotion, environment diff, config-as-code, migration scripts, GitHub Action (ENV-01..03, 05..07).
- **Personalization:** variants and segments (PERS-01).
- **Ops and org:** usage dashboard, log streams, warehouse export (OPS-03..05). Project cloning and templates (ORG-03).
- **Collaboration:** real-time co-editing, tasks, activity feed (COL-02, 04, 06).

**Exit criteria:** every Hygraph feature in the FEATURES.md "H" column marked P1/P2 is implemented.

## P3 — Beyond parity

- **Modeling and fields:** computed fields (MOD-15), video (FT-20).
- **Editing:** offline editing (ED-15).
- **Workflows:** AI workflow steps, SLAs, language workflows (WF-03..05).
- **Delivery:** static export (CDN-04), historical preview (PRV-06), site search API (SRCH-04).
- **Federation:** remote references UI, cross-project references (FED-04, 05).
- **Assets:** asset versioning, video streaming, shared library (AST-07..09).
- **AI:** Agent Builder, Agent Skills (AI-07, 09).
- **Extensibility:** Automations builder, sandboxed functions, marketplace (EXT-04..06).
- **Personalization:** A/B experiments, rule-based delivery (PERS-02, 03).
- **Org:** multi-tenant cloud (ORG-04).
