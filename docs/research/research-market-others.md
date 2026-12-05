I couldn't write `local://research-market-others.md`. This session was in read-only plan mode and had no file-write tool, so the full document is below for you to save as that file. I used only `read` on primary pages, no `web_search` and no browser. Items marked **[INFERENCE]** are from memory and I did not check them against a page.

---

# Remaining headless/visual CMS market — distinctive features only (as of 2026-12-05)

## Feature inventory (per vendor, best-in-class only)

### Storyblok ([pricing](https://www.storyblok.com/pricing), [visual editor](https://www.storyblok.com/docs/manuals/visual-editor), [Strata](https://www.storyblok.com/docs/manuals/strata), [Agents](https://www.storyblok.com/docs/manuals/agents))

- **Visual Editor**: an iframe preview with hover controls on each block; Desktop/Mobile/Full-width switching; a Layers outline; a Form/Visual toggle; comments on any field with @mentions; Stack view to edit linked stories in a floating editor. Available on all plans.
- **Nestable "blocks" field**: a component tree that is the core of page composition. Block **Presets** are pre-filled blocks with a screenshot, and one can be the default. Component caps: 200 (Starter), 600 (Growth), unlimited (Premium).
- Story statuses are draft, published, changed and scheduled. Scheduling can be per language. Single-story scheduling is capped at 2 on Growth and 100 on Premium.
- **Releases** (20 on Premium, unlimited on Elite) with **Release Merging**; **Pipelines** (content staging, 5 stages on Premium); **Environments**; Custom Workflows (2 on Premium); **language-specific workflows**; field-level translation workflows. All of these are Premium or Elite only.
- **Strata**: a semantic vector search layer. It indexes the stories on the default branch in the default language, with separate draft and published indexes. Queries in other languages still match. It reindexes daily, and only changed stories on manual runs. It has Content Delivery API (CDA) and Management API (MAPI) `search` endpoints and is retrieval-only. Elite plan, 1 space.
- **Agents** (Labs beta): 23 tools, 12 read and 11 write. Every write needs inline approval and is attributed to the prompting user. Built-in checks: content health audit, SEO check, link graph, translation status. Custom agents can run as **scheduled tasks** (daily, weekly or interval). Metered in AI credits (25k free; 100k–500k on Growth). Bring-your-own AI and "AI branding" are on Elite.
- **FlowMotion**: a separate workflow-automation product, 40k–180k+ executions per month and 365-day history.
- Native **A/B testing ("Experiments")**, AI SEO, taxonomies (20 × 20k terms), shared asset libraries, Multi-Space Content Distribution (Elite), Historical Visual Preview, History Comparison View, "Visualize unpublished relations". GraphQL is enterprise-only.
- Plugin types: Field, Space and Tool plugins. Space and Tool plugins are Premium only.
- Limits: Starter is free with 1 seat (max 2), 100k API requests and 2 locales. Growth is $99 with 5 seats (max 10), 1M requests and $10 per extra 1M. Growth Plus is $349 with 15 seats, 4M requests and 10 locales. Version retention is 1 day / 30 days / 180 days / unlimited by tier. The uptime SLA is 97% on Growth and 99.9–99.99% on enterprise plans.

### Prismic ([pricing](https://prismic.io/pricing), [page builder](https://prismic.io/page-builder), [Slice Machine](https://prismic.io/docs/slice-machine))

- **Slices**: reusable page sections with variations, built as code components (Next, Nuxt, SvelteKit) and dragged into pages by editors. Customer quote: "200 bespoke pages from 10 slices".
- **Slice Machine was deprecated in 2026.** It is replaced by the browser-based **Type Builder** plus the **Prismic CLI** (`npx prismic init`), which syncs models, generates TypeScript types and scaffolds components. An **Agent Skill** is available (`npx skills add prismicio/skills`).
- **Prismic MCP** is on every plan, including Free. Claude or ChatGPT can draft pages _only from approved slices_; AI cannot create slices, delete pages or publish, and all output lands as drafts in a **release**. Prismic calls this an "agentic web platform".
- Comments on pages, shareable previews, releases and scheduling are included on all plans.
- Pricing is per repository: Free has unlimited documents, types and assets with 4M API calls. Then $10, $25, $150 and $675 per month. Overages are hard caps on Free and paid at $0.25–0.30/GB above that. Its pricing headline: "Some headless CMS platforms have restructured pricing and raised their floors this year."

### DatoCMS ([pricing](https://www.datocms.com/pricing.md), [changelog](https://www.datocms.com/product-updates.md), [visual editing](https://www.datocms.com/docs/visual-editing.md))

- **Modular blocks and Structured Text** (DAST). Since 2026-11 the limits are 1,000 blocks and 1MB per record (Enterprise 3,000 and 3MB), nesting up to 5 levels deep, with the block budget shared across a record's locales.
- **Sandbox environments**: fast fork, **primary environment hot-swap**, scripted migrations with **auto-generated migration scripts**, maintenance mode and instant rollback. 3 included, €39 each beyond that.
- **Visual Editing on every plan**: stega via `@datocms/content-link` (`contentLink: 'v1'` plus `stripStega()`); a Web Previews plugin with a side-by-side "Visual" tab, **bidirectional navigation**, multiple frontends and the Real-time Updates API. Compatible with Vercel Content Link.
- **Site Search** (5k spiderable pages on Pro); a Video streaming API with adaptive bitrate (4K on Enterprise); cache tags; webhook custom transformations.
- **MCP server** with an OAuth consent screen and three access levels (read only / read and edit content / anything you can), connected until revoked. LLM-ready docs.
- New in 2026: read-only API tokens by default, regex find-and-replace across records, a broken-link scanner, plugin dev workflows (point at a local server, pin versions) and a full redesign shipping in December 2026.
- Per-locale roles, white-label, custom asset storage (S3/GCP), static webhook IPs and code escrow are Enterprise only. Pro is €149–199/month with granular overages (e.g. €9 per extra 1M CDA calls).

### Contentstack ([pricing](https://www.contentstack.com/pricing), [Agent OS](https://www.contentstack.com/platforms/agent-os), [Content Cloud](https://www.contentstack.com/platforms/content-cloud))

- Now sold as an "AXP" with three parts: **Content Cloud** (CMS, Visual Editing, **Brand Kit**, Assets, **Launch** front-end hosting), **Agent OS** and **Data Cloud** (Lytics CDP, real-time context, intent prediction, journey orchestration).
- **Brand Kit**: enforces voice, tone, visual rules and product knowledge on human and AI output. Free on every plan.
- **Agent OS**:
  - **Polaris**, an in-app AI companion.
  - **Agent Builder**, for custom guardrailed agents.
  - **Automations**, deterministic workflows that replace the older "Automation Hub" (the naming change is **[INFERENCE]**).
  - Skills and MCP integration, LLM choice, and reporting in AI credits: 500k free, 2M on Growth, 10M+ on Enterprise.
- Example agents they ship: page creation from documents, brand QA, **GEO optimisation** (rewrites metadata for AI-search visibility), image tagging and localisation drafting.
- Pricing: Free / $29 / $299 / Enterprise. Free is capped at 1k entries and 10 content types; Growth has 20k entries and 2 custom roles. Personalize and Lytics are Enterprise only. The Enterprise uptime SLA is 99.5%.

### Kontent.ai ([features](https://kontent.ai/features/), [Agentic CMS](https://kontent.ai/blog/meet-kontent-ai-agentic-cms/), [blog](https://kontent.ai/blog/), [pricing](https://kontent.ai/pricing/))

- Governance-first modelling:
  - projects → spaces → **collections**, which decide which authors may use which content;
  - taxonomies with AI auto-tagging;
  - a modelling playbook;
  - **Mission Control**, an operations dashboard;
  - **Web Spotlight**, visual page management.
- **Expert Agents** (2026-03-31): configured in natural language, embedded in workflow steps (review, localisation, SEO, compliance), run continuously and respect roles and permissions.
- **Aiko**, an assistant with connectors to Asana, Confluence and others, and a Lovable connector.
- Since 2026-12, agents leave **comments and suggestions** rather than direct edits, and every agent change is logged and reversible.
- Notable use cases: compliance (EU EmpCo greenwashing directive), content-decay detection, profile-less personalisation (location, date, weather).
- Compliance: HIPAA, GLBA, SOC 2, ISO 27001/27017, CSA STAR. 24/7 in-app chat on all plans. Pricing is quote-based "Flex" (slider).

### Builder.io ([pricing](https://www.builder.io/pricing), [Code](https://www.builder.io/platform/code), [docs](https://www.builder.io/c/docs/intro))

- Two products: **Builder Code** (formerly Fusion) and **Builder Content**, the visual CMS (formerly Publish).
- Builder Code is code-aware AI generation against _your_ repo and design system:
  - **Design System Intelligence**;
  - a Figma plugin that maps designs to your components;
  - visual editing that writes back to code;
  - a branch/PR workflow;
  - **Builder MCP**, to push and pull branches with Cursor, Claude Code or Codex;
  - private link to repos behind a firewall.
- Builder Content: visual drag-and-drop with registered custom components, A/B testing and personalisation/targeting **[INFERENCE: features not seen on the 2026 pages read]**.
- Pricing is per user: Free / $24 / $40 / Enterprise, with agent credits (500 per month, then $25 per 500). Enterprise adds Azure DevOps and self-hosted git.

### TinaCMS ([docs](https://tina.io/docs), [pricing](https://tina.io/pricing))

- **Git-backed**: Markdown, MDX and JSON live in your repo, and every save is a commit.
- Schema-as-code in `tina/config.ts`; a GraphQL API with a generated typed client; local mode reads files directly; self-hosted or TinaCloud backend; React visual editing at `/admin`.
- **Editorial Workflow** (branch-based drafts and PRs) is on the Team plan, $29/month per project.
- Pricing: Free has 2 users and 100GB. Business is $299 with 20 users. Enterprise adds GitHub Enterprise and SSO. Assets are capped at 100MB. AI Assist is still "coming soon".

### Keystone ([GitHub](https://github.com/keystonejs/keystone))

- A schema-in-TypeScript Node CMS: generates GraphQL plus an Admin UI, Prisma-backed **[INFERENCE]**, and a **Document field** for structured rich text with inline components. MIT, about 10k stars.
- Activity is low-key (Thinkmill). It remains a reference design for schema-first code CMSs.

### Webiny ([deployment targets](https://www.webiny.com/docs/get-started/deployment-targets), [editions](https://www.webiny.com/docs/get-started/upgrade))

- **Self-hosted serverless on your own AWS**: Lambda, DynamoDB (with optional OpenSearch, about $25/month minimum per environment), S3, CloudFront and Cognito (SSO via Cognito federation).
- `yarn webiny deploy` with dev, staging and prod environments. Load-tested from 0 to 100k concurrent users.
- **Multi-tenancy** in the storage layer, **field-level permissions**, RBAC and publishing workflows are in Business ($79 / $299 / $599 per month). SSO, audit logs and team management are Enterprise. The Community edition is MIT and includes the Website Builder, Headless CMS and File Manager.
- **Standalone** (alpha): a single Node process on SQLite or Postgres. No content migration to or from AWS, and the database setup choice is permanent.

### Ghost ([Ghost 6](https://ghost.org/changelog/6/), [changelog](https://ghost.org/changelog/))

- Built-in memberships, newsletters and Stripe subscriptions with **0% platform fee**: 135 currencies, free trials, tips, gift subscriptions, offers and automatic sales tax.
- Ghost 6.0 (2025-08-04) added **ActivityPub social-web distribution** (Bluesky, Threads, Mastodon, Flipboard) and **first-party cookieless analytics** on Tinybird/ClickHouse.
- Late-2026 additions: member automations (welcome sequences, lifecycle triggers), custom member fields, shipping addresses, comment analytics, and visibility rules on cards in both web and email.
- Native comments, search, recommendations and an editor with post history. Docker Compose is the default install from 7.0.

### Decap CMS ([intro](https://decapcms.org/docs/intro/))

- A React single-page app that commits through the GitHub, GitLab or Bitbucket APIs. Two-file install, works with any static site generator, custom preview templates and widgets, and an **editorial workflow** that maps draft/review/ready to PRs and branches.
- No server to run, but the project is community-maintained and its velocity has slowed **[INFERENCE]**.

### Agility CMS ([pricing](https://agilitycms.com/product/pricing))

- **Page Management with Sitemaps**: editor-owned page trees and routes, with multiple sites per instance.
- **Unlimited locales and content models on every plan**, unlimited API requests, a "Perfect Fit Guarantee" money-back, price lock for up to 3 years, and warnings before overages instead of surprise bills.
- Price floor: Starter is $1,425/month billed annually for 10 users and 50k entries.

### Statamic and Craft (brief) ([Statamic](https://statamic.com/), [Craft blog](https://craftcms.com/blog))

- **Statamic** (Laravel): flat files (YAML/Markdown in git) that move to a database without template changes; 40+ field types; the Bard block editor; Live Preview; multi-site; Forms 2.0 and Forms Pro (Nov 2026); Sherpa, a no-terminal Mac app.
- **Craft**: 5.12 shipped built-in MCP servers and authenticated GraphQL. The Craft 6 beta (ported to Laravel) adds an AI assistant, publishing workflows and releases.

### Notable 2025–2026 newcomers and shifts

- **Cloudflare EmDash** (beta 2026-04-01, MIT, [post](https://blog.cloudflare.com/emdash-wordpress/)):
  - a TypeScript and Astro 6 "WordPress successor";
  - plugins run in **sandboxed Dynamic Worker isolates** with manifest-declared capabilities (e.g. `read:content`, `email:send`, per-hostname network access);
  - **built-in x402 pay-per-request for agents**;
  - passkeys by default;
  - a built-in MCP server, CLI and Agent Skills;
  - WordPress WXR import;
  - scale-to-zero.
- **Payload** joined **Figma** (2025-06) and is the backend for Figma Make apps. The **4.0 beta** (2026-10-19) adds a framework-adapter pattern with **TanStack Start support**, hierarchies (folders, tags, trees) as a core primitive, DAM upgrades (original files retained, file versioning), MCP with tools on by default and per-collection agent instructions, and Payload Skills. ([post](https://payloadcms.com/posts/blog/payload-4-beta-redesigned-admin-tanstack-mcp))
- The **"no CMS" counter-trend**: Lee Robinson moved cursor.com from Sanity to Markdown + git + agents (about $260 and 344 agent requests), and Sanity published a rebuttal. ([Sanity](https://www.sanity.io/blog/you-should-never-build-a-cms), [HN discussion](https://next.jazzsequence.com/posts/the-cms-is-dead-long-live-the-cms))

## Standout / differentiating features (what to beat)

1. **Agents with governance**: draft-only writes, approval prompts, suggestions instead of edits, attribution to a user, scheduled agents (Prismic, Storyblok, Kontent.ai).
2. **Visual editing with no setup tax**: stega plus side-by-side editing and bidirectional sync on every plan (DatoCMS).
3. **Environment fork and hot-swap with auto-generated migrations** (DatoCMS).
4. **Brand governance as data** that agents must obey (Contentstack Brand Kit).
5. **Sandboxed, capability-scoped plugins** (EmDash).
6. **Monetisation primitives**: memberships and x402 (Ghost, EmDash).
7. **Predictable pricing** as a selling point (Agility, Prismic).

## Cross-market trends 2025-2026

- **AI agents in the CMS**: chat assistants are giving way to autonomous, workflow-embedded, scheduled agents billed in AI credits, with GEO (optimising for AI search) as a new job.
- **MCP servers are table stakes**: Prismic, DatoCMS (OAuth with access levels), Builder, Craft 5.12, Payload 4, EmDash and Sanity all ship one. Agent Skills and `llms.txt` are emerging alongside them.
- **Visual editing standard**: stega-encoded content source maps (Vercel Content Link compatible) plus an overlay component plus an iframe postMessage bridge. The known pitfall is that stega characters break string comparisons, hence `stripStega`.
- **Real-time collaboration**: live presence and co-editing (DatoCMS live collaboration, Storyblok collaboration). Sanity frames CRDT-style editing as the answer to git merge conflicts.
- **Composable vs. DXP**: Contentstack (CDP, hosting, personalisation) and Storyblok (FlowMotion, A/B testing, Strata) are bundling back toward suites.
- **Personalisation and A/B testing** are native but usually Enterprise-gated (Storyblok A/B, Contentstack Personalize, Kontent.ai rule-based).
- **Content federation and multi-space distribution** (Storyblok Elite).
- **Semantic search and embeddings** built in (Storyblok Strata; DatoCMS Site Search is keyword-based).
- **Edge and serverless delivery**: Webiny on Lambda, EmDash on Workers, CDN cache tags (DatoCMS).
- **Typegen and schema-as-code**: Prismic CLI types, Tina config, Payload/Keystone/EmDash seed schemas, DatoCMS migrations.
- **Branching and releases**: Storyblok Releases with merging and Pipelines, Prismic releases, DatoCMS sandboxes, Craft 6 releases.

## Common user complaints

- **Pricing cliffs**: Storyblok jumps from $349 self-serve to custom pricing for GraphQL, SSO, releases and environments. Contentful's tiers are seen as "far too expensive for a small company" ([HN](https://news.ycombinator.com/item?id=24866586)). Agility starts at $1,425/month. Prismic advertises against 2026 floor rises.
- **Hard caps and overages**: free tiers stop serving at the limit (DatoCMS, Prismic). Requests, records and locales are metered (DatoCMS €19 per locale; Storyblok $20 per locale).
- **Localization costs**: locales gated by tier (Contentstack 2 until Enterprise; Storyblok 10 on Growth Plus).
- **Short history retention**: 1 day on Storyblok Starter, 3 days on DatoCMS Free.
- **Preview setup pain**: draft modes, tokens, data attributes and three separate logins (as conceded by Sanity). Stega side effects.
- **Lock-in**: proprietary schemas and rich-text formats. Webiny's database choice is irreversible.
- **Build-time rate limits**: DatoCMS added retry jitter in 2026-09.
- **Hidden infrastructure cost**: e.g. Webiny's OpenSearch at about $25/month per environment.

## Sources

https://www.storyblok.com/pricing · https://www.storyblok.com/docs/manuals/visual-editor · https://www.storyblok.com/docs/manuals/strata · https://www.storyblok.com/docs/manuals/agents · https://prismic.io/pricing · https://prismic.io/page-builder · https://prismic.io/docs/slice-machine · https://www.datocms.com/pricing.md · https://www.datocms.com/product-updates.md · https://www.datocms.com/docs/visual-editing.md · https://www.contentstack.com/pricing · https://www.contentstack.com/platforms/agent-os · https://www.contentstack.com/platforms/content-cloud · https://kontent.ai/pricing/ · https://kontent.ai/features/ · https://kontent.ai/blog/ · https://kontent.ai/blog/meet-kontent-ai-agentic-cms/ · https://www.builder.io/pricing · https://www.builder.io/platform/code · https://www.builder.io/c/docs/intro · https://tina.io/pricing · https://tina.io/docs · https://github.com/keystonejs/keystone · https://www.webiny.com/docs/get-started/deployment-targets · https://www.webiny.com/docs/get-started/upgrade · https://ghost.org/changelog/ · https://ghost.org/changelog/6/ · https://decapcms.org/docs/intro/ · https://agilitycms.com/product/pricing · https://statamic.com/ · https://craftcms.com/blog · https://payloadcms.com/posts/blog/payload-4-beta-redesigned-admin-tanstack-mcp · https://blog.cloudflare.com/emdash-wordpress/ · https://www.sanity.io/blog/you-should-never-build-a-cms · https://next.jazzsequence.com/posts/the-cms-is-dead-long-live-the-cms · https://hn.algolia.com (Contentful pricing comments)

---

**Summary**

- **Agents are now standard.** Kontent.ai has Expert Agents (Mar 2026) and in-editor AI suggestions (Dec 2026). Contentstack has Agent OS (Polaris, Agent Builder, Automations) plus a free Brand Kit. Storyblok has Agents in beta: 23 tools, approval needed for every write, and scheduled custom agents. The pattern is drafts, approvals and an audit trail. Prismic goes furthest on limits: AI can only use approved slices and its output lands as drafts in a release.
- **MCP servers are everywhere:** Prismic, DatoCMS, Builder, Craft 5.12, Payload 4 and EmDash all ship one.
- **The visual-editing standard is stega plus overlays plus an iframe bridge.** DatoCMS sets the bar by offering it on every plan, with bidirectional navigation.
- **Two newcomers matter most for our build:**
  - **Payload 4 beta** (now part of Figma) supports TanStack Start. That makes it our most direct OSS competitor on the same stack.
  - **Cloudflare EmDash** has sandboxed, capability-scoped plugins, built-in x402 pay-per-request for agents, and an MCP server.
- **Self-hosted designs to learn from:** Webiny (serverless on your own AWS, multi-tenancy only on paid tiers) and git-backed tools (Tina, Decap, Statamic flat files).
- **What users complain about:** pricing cliffs (Storyblok's $349 → custom jump, Agility's $1,425/month floor), metered locales, short history retention, painful preview setup and lock-in.
- **Gaps to beat:** an open schema-as-code model, Convex real-time collaboration, governed agents and visual editing included free on every tier.

Save the document above to `local://research-market-others.md`.
