# Payload, Strapi and Directus: updated inventory (as of 2026-12-05)

I still couldn't write the artifact: this session only has read, grep and glob. Main needs to save this text to `local://research-oss-payload-strapi-directus.md`.

**Verification:** items marked **[V]** come from pages I read this session, and their source links are in each heading. Items marked **[I]** come from what I already knew (up to about mid-2025) and still need checking.

I didn't read any popular GitHub issues or discussions, which the follow-up asked for. Every "pain point" link below goes to a bug or security fix in a release note, not to complaints from users.

**Corrections to my first reply:**

- Directus is now on **v12**, not v11.
- Directus's licence is now the **MSCL-1.0-GPL**, not BSL 1.1.
- Payload's **4.0 beta** supports TanStack Start, which is the stack we plan to use.

## Payload (MIT)

Sources: [docs](https://payloadcms.com/docs/getting-started/what-is-payload), [releases](https://github.com/payloadcms/payload/releases), [blog](https://payloadcms.com/posts/blog), [4.0 beta post](https://payloadcms.com/posts/blog/payload-4-beta-redesigned-admin-tanstack-mcp), [plugins](https://payloadcms.com/docs/plugins/overview)

**Core (verified) [V]**

- The schema is code: one TypeScript config produces the admin panel, the database layer with migrations, REST, GraphQL and the Local (direct Node.js) API.
- Also built in: auth, access control at document, field and operation level, uploads with resizing and focal-point cropping, and live preview.
- Databases: MongoDB and Postgres. A D1/SQLite adapter exists too (it appears in the 3.94.1 release notes).
- Storage adapters seen in release notes: S3 and Azure, both with resumable uploads in 4.0 beta 10. The cloud-storage plugin also exists.
- Plugins seen in release notes or docs: multi-tenant, MCP (with an `access` option to limit who can use it), form builder and SEO.
- The plugin docs give example uses such as ecommerce and encryption. Third-party plugins are listed under the GitHub topic `payload-plugin`.
- Release-note fixes confirm these features exist: polymorphic joins, `hasMany` relationships, scheduled publish (with a permission check), version diffs, autosave, Lexical's slash menu, HTML/JSX converters, and CSV import/export.

**Fields, hooks, auth, querying and jobs [I]**

- Field types: array, blocks, group, tabs, row, collapsible, join, virtual fields, polymorphic relationship, point, code and JSON.
- Hooks at collection, field and global level.
- Access functions can return a `where` query, which gives row-level access.
- Auth collections, API keys and custom auth strategies.
- Querying with `where`, `depth`, `select` and `populate`.
- A jobs queue with tasks and workflows.
- Plugins for redirects, nested docs and search.
- Custom components and views via an import map.
- Field-level localization with fallback.
- Query presets, folders and trash.

**Launches Jan 2025 – Dec 2026**

- 2025-06-17: Payload joins Figma [V]. It now powers the backend for Figma Make apps [V].
- 2025-10-03: one-click deploy to Cloudflare [V].
- 2026-06-09: first preview of 4.0 [V].
- 2026-09-10: the UI components were documented [V].
- 2026-10-19: **4.0 beta** [V]:
  - Framework adapter pattern, with TanStack Start as the first adapter besides Next.js.
  - Redesigned admin on a design system based on Figma's: tokens and a new sidebar. WCAG 2.2 AA is a stated goal, still in progress.
  - **Hierarchies** become a core primitive for folders, tags and taxonomies, and will replace the nested docs plugin.
  - Asset management: grid view, PDF and video previews, paste a file or URL from the clipboard, file versioning, and the original file is kept after image processing. Localized files are planned.
  - Rebuilt MCP integration: tools on by default, no API key needed in local development, and agent instructions set per collection or global.
- Latest versions: 3.94.2 and 4.0.0-beta.12 (2026-11-24). Both are security releases [V].

**Pain points [V]**

- Many access-control bypass fixes in Nov 2026: related read access not applied to draft filters, server-function dispatch, and schedule-publish permissions ([3.94.2](https://github.com/payloadcms/payload/releases/tag/v3.94.2)).
- Drizzle/Postgres data-integrity bugs: orphaned `_rels` rows, lost nested block rows, long index names (fixed in [3.94.1](https://github.com/payloadcms/payload/releases/tag/v3.94.1)).
- 4.0 requires Next.js 16.4.5 or later [V].
- Payload Cloud has not had a new post since 2023. [I] that it is paused.

## Strapi (MIT Community Edition plus paid editions)

Sources: [pricing](https://strapi.io/pricing-cms), [releases](https://github.com/strapi/strapi/releases)

**Plans [V]**

- **Community:** RBAC, REST and GraphQL, i18n, Draft & Publish, Media Library, webhooks, dynamic zones, API tokens, custom fields, Blocks editor, import/export/transfer, cron jobs, Marketplace. Databases: Postgres, MySQL, MariaDB.
- **Growth ($45 a month for 3 users, then $15 per user):** Live Preview, Releases, Content History with 14-day retention, Strapi AI with 1,000 credits a month (extra credits $1.50 per 100). SSO is an add-on at $150 a month plus $50 per user.
- **Enterprise:** adds Review Workflows, Audit Logs, SSO, Strapi AI using your own model with unlimited usage, a SOC 2 report, and an offline-licensing add-on.
- Strapi AI covers content modeling, translation and media tagging.

**From 2026 release notes [V]**

- Built-in **MCP server**, including `list_*` tools. Writes made through MCP and through the content API now create Content History versions ([5.65.0](https://github.com/strapi/strapi/releases/tag/v5.65.0)).
- History shows the source and author of each version ([5.64.0](https://github.com/strapi/strapi/releases/tag/v5.64.0)).
- **Partial releases** ([5.62.0](https://github.com/strapi/strapi/releases/tag/v5.62.0)).
- An `strapi openapi generate` command exists, and document IDs are cuid2 strings.
- Strict relations are configured with `api.documents.strictRelations`.
- Media library folders.
- Audit log CSV export.
- Admin license usage is now counted across environments (an enterprise-edition change).

**Architecture [I]**

- The Content-Type Builder works only in development mode and writes JSON schema files.
- Components and dynamic zones; the Document Service API with document middlewares.
- `filters`, `populate` and `fields` query parameters.
- The Users & Permissions plugin.
- Strapi Cloud.

**Pain points [V]**

- Filters used to silently drop conditions and return every entry, including `$in: []` and over-long `$or` lists. Fixed in [5.63.0](https://github.com/strapi/strapi/releases/tag/v5.63.0).
- `required` on relations was never enforced by the API (5.64).
- MCP built every tool schema on every request and ran out of heap memory (5.60).
- Release publishing sent duplicate webhooks (5.61).
- The release cadence is weekly and includes many breaking changes inside minor versions.

## Directus (MSCL-1.0-GPL)

Sources: [license](https://directus.com/license), [pricing](https://directus.com/pricing), [AI](https://directus.com/ai), [releases](https://github.com/directus/directus/releases)

**Licence [V]**

- Source-available. Anything except a "Competing Use" is allowed, and the licence-key checks must not be bypassed.
- Each version automatically becomes GPL-3.0 four years after release.
- The Open Innovation Grant makes it free for organisations under $5M revenue and fewer than 50 employees.

**Pricing [V]**

- Core: $89 a month (3 seats, 25 collections, 5 Flows).
- Team: $588 a month on yearly billing, $698 monthly (10 SSO seats, 50 collections, 20 Flows).
- Enterprise: custom pricing, with SAML/OIDC, your own LLM, AI Translations and offline mode.
- The page contradicts itself: its FAQ quotes Team at $499 a month yearly or $599 monthly, and says cloud hosting adds $89 a month on Core and Team.

**AI [V]**

- The AI Assistant (OpenAI, Anthropic, Gemini, and OpenRouter as of 12.7) and a **native MCP server at `/mcp`** come with every tier, including free.
- Agents use the same permission system as human users, and every action is logged.

**Releases [V]**

- v12.6: Node 26 required; new `richtext` extension type (Tiptap nodes); SchemaBuilder gains `snapshot()` and `types()`.
- v12.6.1: CLI **Environment Sync** now includes presets.
- v12.7 (2026-11-18):
  - New AI Text and AI Image Flow operations.
  - Card choice interfaces.
  - Many new WYSIWYG options.
  - Limits on query complexity: `QUERY_FILTER_MAX_NODES` (default 10000) and `QUERY_FILTER_MAX_DEPTH` (default 50).
  - `MAX_PAYLOAD_SIZE` now applies to WebSocket messages.

**Also confirmed in release notes [V]:** realtime over WebSockets, Flows, revisions with retention, a calendar layout, and storage drivers for S3, Azure, GCS, Cloudinary and Supabase.

**Not yet confirmed [I]:** database-first schema over existing SQL databases; M2A (many-to-any) builder fields; policies-based access; Insights dashboards; the Visual Editor and Content Versioning; the extension types.

**Pain points [V]**

- WebSocket delete events ignored read permissions ([12.7](https://github.com/directus/directus/releases/tag/v12.7.0)).
- Unbounded filter-query denial-of-service.
- Breaking changes to environment-variable parsing in a minor version.
- Seat and collection caps with an abrupt price jump. The pricing FAQ admits the gap: "Why is there nothing between Core and $499/mo?"

## Standout features and gaps worth beating

- Payload's typed config-as-code, Local API and new hierarchies, plus TanStack support.
- Directus's database-first approach, Flows with AI, and MCP for agents under the same governance as people.
- Strapi's MCP writes recorded in history.

Gaps we could beat:

- All three still gate SSO, workflows and audit logs, or restrict them by licence.
- Security bugs in access-control enforcement keep recurring in all three.
- None offers real-time collaborative editing or federation in the Hygraph sense.

### Critical Files for Implementation

- `local://research-oss-payload-strapi-directus.md` — needs to be written from this reply.
