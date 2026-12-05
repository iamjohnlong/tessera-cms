# Competitive Research (2026-12-05)

## Hygraph (primary target)

GraphQL-native headless CMS with content federation.

**Plans:**

- Hobby free; Growth from $199/month; Enterprise roughly $32k–$300k/year.
- Low tier limits:
  - 2–3 locales, then $150/month each;
  - 2 stages;
  - 1–2 environments;
  - version retention 0–14 days.
- Enterprise only: scheduling, releases, workflows, variants, custom roles, SSO, audit logs (90 days), taxonomies.

**Notable capabilities:**

- Field types: String (single, multi, markdown, slug with templates), Rich Text (Slate AST, html, markdown, text), Int, Float, Boolean, Date, DateTime, JSON, Asset, Color, Location, Enum, Taxonomy, references (one-way/two-way, union), basic and modular components, remote fields.
- Filtering: per-type operators, `documentInStages_*`, `compareWithParent`, JSON path filters. Rich text, multi-value fields, colors and coordinates can't be filtered. Max page size 100.
- Mutations: create, update, upsert, delete, publish, unpublish, batch operations, nested relation operations.
- Stages: DRAFT/PUBLISHED plus up to 5 custom; versions on publish.
- Releases: limited to 50 items and 50 pending.
- Workflows: steps with role/PAT access, publish-on-step, webhooks on transitions, AI agent steps.
- Caching: about 190 edge locations. The high-performance endpoint invalidates per model and stage, per entry in some cases, and serves stale content for 24 hours when the origin fails. Uncached requests are limited to 5/25/500 per second.
- Webhooks: model, stage, action and source filters; 3 s timeout, 5 attempts; HMAC signature.
- Permissions: 7 actions × model × locale × stage, with `where` conditions (no localized fields).
- Environments: clone, then promote by renaming.
- Schema as code: Management SDK, and a CLI (beta Dec 2026) with `hygraph.config.ts` plan/apply covering schema only.
- App Framework: field, sidebar and page locations.
- Studio: content views, Click to Edit, Content Freeze, cross-project copy.
- AI: agents (Translator, SEO/GEO, Summarizer) with diff review, MCP server.

**Gaps we exploit:**

- Plan gating.
- Relation rules not enforced by the API.
- Unfilterable field types.
- 50-item releases.
- Rename-based promotion.
- Schema-only CLI.
- Webhook delays.

## Sanity

- **Strengths:**
  - Schema-as-code; customizable Studio (structure builder, custom inputs, plugins).
  - Content Lake with GROQ and GraphQL; Portable Text.
  - Real-time co-editing and presence; comments and tasks.
  - Releases with perspectives.
  - Presentation tool and visual editing with stega; Live Content API.
  - AI: Content Agent, Agent Actions, Context knowledge bases (GA Nov 2026), MCP server.
  - App SDK, Media Library, Workflows product, TypeGen.
- **Weaknesses:** expensive add-ons ($999/month per extra dataset); developer-heavy.

## Contentful

- **Strengths:**
  - Enterprise governance: custom roles, tag permissions, SSO/SCIM, observability log streaming.
  - Environments with aliases.
  - App Framework with Functions, Automations (visual builder), Content Operations Agent (GA Nov 2026), AI Actions.
  - Personalization/experimentation (Ninetailed).
  - Taxonomy; Sync API.
- **Weaknesses:**
  - Rate limits: CDA 55 req/s uncached.
  - Small free tier caps (2 locales, 25 content types).
  - Add-on sprawl.

## Payload (MIT, Figma-owned)

- Code-first TypeScript config that generates the admin UI, REST, GraphQL and the Local API.
- Field-, row- and operation-level access functions; hooks everywhere.
- Lexical editor; blocks; join fields; jobs queue; plugins (SEO, forms, redirects, multi-tenant, import/export, MCP).
- **4.0 beta (Oct 2026):** a TanStack Start adapter, hierarchies, DAM upgrades, MCP on by default. **This makes Payload the closest OSS competitor on the TanStack stack.** Payload's admin is React; Tessera's Studio is Solid with ui-sdk.
- Pain points: recurring access-control bypass fixes, Drizzle/Postgres integrity bugs, Next.js coupling.

## Strapi (MIT core + paid)

- UI Content-Type Builder (dev mode only), components and dynamic zones, Document Service API.
- Paid tiers: Releases, Content History, Review Workflows, Audit Logs, SSO add-on.
- Strapi AI (modeling, translation); MCP server with writes recorded in history.
- Pain points: v4→v5 migration, populate ergonomics, filter bugs, paywalled governance.

## Directus (MSCL-1.0-GPL, v12)

- Database-first over existing SQL.
- Flows automation, Insights dashboards, realtime WebSockets.
- Policies-based access, Visual Editor.
- AI Assistant and MCP server on every tier.
- Pain points: licence change, seat/collection caps, price cliffs.

## Visual / page-builder CMSs

- **Storyblok:**
  - Best-in-class visual editor; nestable blocks with presets.
  - Releases with merging, Pipelines, language workflows.
  - Strata semantic search; Agents with approval for every write; FlowMotion automation; A/B experiments.
  - Heavy plan gating.
- **Prismic:** Slices; Type Builder and CLI typegen (Slice Machine deprecated 2026); MCP that drafts only from approved slices into releases.
- **DatoCMS:**
  - Modular blocks and structured text.
  - Sandbox environments with hot-swap and auto-generated migrations.
  - Visual editing on every plan (stega, bidirectional).
  - Site search, video streaming, OAuth MCP with access levels.
- **Builder.io:** visual dev with Figma-to-code (Builder Code), A/B testing.
- **Contentstack:** Agent OS (Polaris, Agent Builder, Automations), Brand Kit governing AI output, Personalize, Lytics CDP.
- **Kontent.ai:** governance-first modeling (collections, spaces), Expert Agents embedded in workflows, agents leave suggestions instead of edits.

## Other notable products

- **TinaCMS:** git-backed Markdown/MDX with branch workflows.
- **Keystone:** schema-in-TypeScript reference design.
- **Webiny:** serverless on your own AWS, multi-tenancy.
- **Ghost:** memberships, newsletters, ActivityPub.
- **Decap:** git-based editorial workflow.
- **Agility:** page trees and sitemaps, unlimited locales, price lock.
- **Craft 5.12 / Statamic:** MCP and flat files.
- **Cloudflare EmDash (2026):** sandboxed capability-scoped plugins, x402 pay-per-request, MCP, WordPress import.

## Cross-market trends 2025–2026

- AI agents embedded in workflows with human approval and audit; GEO (optimizing for AI search).
- MCP servers are table stakes; Agent Skills and `llms.txt`.
- Visual editing standard: stega content source maps + overlays + iframe bridge.
- Real-time collaboration.
- Composable products bundling back into DXPs.
- Native personalization and A/B testing.
- Semantic search and embeddings.
- Edge delivery with tag-based purges.
- Typegen and schema-as-code with plan/apply.
- Releases and branching.

## Common complaints (our positioning)

- Pricing cliffs and plan gating of SSO, workflows, audit logs and locales.
- Metered locales.
- Short history retention.
- Hard API caps.
- Painful preview setup.
- Proprietary rich-text and lock-in.
- Recurring access-control bugs in open-source CMSs.

**Tessera answers with:**

- MIT licence with everything included.
- Unlimited locales, stages and environments.
- Unlimited retention.
- Live preview on reactive Convex with no setup.
- Open formats (ProseMirror JSON, JSONL export).
- One central `requirePermission` path with a test suite.

## Sources

- https://hygraph.com/pricing, https://hygraph.com/docs (api-reference: field-types, filtering, mutations, localization, content-stages, pagination, caching, api-limits, webhooks, environments; developer-guides: remote-sources, content-workflows, scheduled-publishing, content-views, variants; app-framework; hygraph-ai/ai-agents), https://hygraph.com/docs/changelog, https://hygraph.com/blog/cli
- https://www.sanity.io/pricing, https://www.sanity.io/docs/changelog
- https://www.contentful.com/pricing/, https://www.contentful.com/developers/changelog/, https://www.contentful.com/developers/docs/references/content-delivery-api/
- https://payloadcms.com/docs, https://github.com/payloadcms/payload/releases, https://payloadcms.com/posts/blog/payload-4-beta-redesigned-admin-tanstack-mcp
- https://strapi.io/pricing-cms, https://github.com/strapi/strapi/releases
- https://directus.com/pricing, https://directus.com/license, https://directus.com/ai, https://github.com/directus/directus/releases
- https://www.storyblok.com/pricing, https://www.storyblok.com/docs/manuals/visual-editor, https://www.storyblok.com/docs/manuals/strata, https://www.storyblok.com/docs/manuals/agents
- https://prismic.io/pricing, https://prismic.io/docs/slice-machine
- https://www.datocms.com/pricing, https://www.datocms.com/product-updates, https://www.datocms.com/docs/visual-editing
- https://www.contentstack.com/platforms/agent-os, https://kontent.ai/blog/meet-kontent-ai-agentic-cms/, https://www.builder.io/pricing, https://tina.io/docs, https://www.webiny.com/docs, https://ghost.org/changelog/6/, https://decapcms.org/docs/intro/, https://agilitycms.com/product/pricing, https://blog.cloudflare.com/emdash-wordpress/
- Convex: https://docs.convex.dev/production/state/limits, https://docs.convex.dev/database/reading-data/indexes/, https://docs.convex.dev/search/text-search, https://docs.convex.dev/functions/http-actions, https://www.convex.dev/components, https://docs.convex.dev/agents, https://github.com/sshader/graphql-convex
