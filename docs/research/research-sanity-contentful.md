Below is the full updated inventory. I checked the following pages today with `read`:

- Sanity: pricing page and the latest 50 changelog entries (Oct 27 – Dec 4, 2026).
- Contentful: pricing page, the Content Delivery API (CDA) overview, and the changelog from Aug 20 to Dec 1, 2026.

Anything marked [UNVERIFIED] comes from my own knowledge and was not confirmed on a page. I did not read the Sanity docs or the Contentful product pages for the topics you prioritised. The main gaps are listed at the end.

# Sanity

## Pricing and limits (verified: https://www.sanity.io/pricing)

**Free — $0**

- Users: 20 seats and 2 roles.
- Data: 2 public datasets, 10k documents, 2k unique attributes per dataset.
- Webhooks: 2 GROQ-powered webhooks.
- API usage per month: 1M CDN requests and 250k API requests.
- Assets and bandwidth: 100GB each.
- Live API: 1k connections per dataset, 15-minute retention.
- Includes Content Agent, Sanity Context (Knowledge Base on the Free plan), Compute and Agent Actions, live preview and visual editing.

**Growth — $15 per seat per month**

- Users: 50 seats and 5 roles.
- Data: 2 datasets (private or public), 25k documents, 10k unique attributes.
- Webhooks: 4 GROQ-powered webhooks.
- Adds Comments, Tasks, Scheduled drafts and AI Assist.
- Pay-as-you-go overages:
  - $1 per 250k CDN requests and $1 per 25k API requests.
  - $0.50 per GB of assets and $0.30 per GB of bandwidth.

**Enterprise — custom pricing**

- Custom seats, roles and access control.
- User Attributes.
- SAML SSO.
- Custom history retention and custom usage quotas.
- SLA and an onboarding program.
- Media Library is an add-on.

**Add-ons**

- Dedicated support: $799 per month.
- Increased quota: $299 per month for 50k documents, 5M CDN requests, 1M API requests, 500GB bandwidth and 500GB assets.
- Extra dataset: $999 per dataset per month.
- Context Knowledge Bases: $299 per month for 5 Knowledge Bases, 50k source chunks and scheduled refreshes.

**Features listed in the comparison table:** free Studio hosting, Presentation tool and page building, real-time editing, multiplayer presence, comments and task management.

## Core platform [UNVERIFIED unless a source is given]

- **Content Lake:** real-time JSON store with transactions, patches and listeners. JSONMatch `insert` patches are confirmed by a Nov 12, 2026 changelog fix.
- **Querying:** GROQ, plus a GraphQL API deployed from the schema.
- **Schema as code:** TypeScript schema with code-defined validation.
- **Field types:** string, text, number, boolean, date and datetime, url, slug, image, file, geopoint, reference, cross-dataset and global references, array, object, and Portable Text.
- **TypeGen:** generates types from the schema. `@sanity/image-url` 2.2.0 accepts TypeGen image results without casts (changelog, Nov 16, 2026).

## Studio, current version v6.x (changelog)

- **Version 7 is in preparation** (v6.27.0, Dec 2, 2026).
- **v6.24.0 (Nov 17):** stable singletons API and fewer real-time connections.
- **v6.23.0:** video thumbnails, version previews on hover, and search by URL.
- **v6.25.0:** `sanity/i18n` entry point, listener counts in diagnostics, and release permission fixes.
- **v6.26.0:** background tabs release their connections; the Vision redesign beta was removed.
- **Customisation:** Structure Builder, custom inputs, document actions, badges and plugins [UNVERIFIED].

## Collaboration and workflow

- **Workflows:** a product in its own right, at v0.39.0 (Nov 16, 2026). It ships as four packages and adds "start roles", and v0.38.0 has two runtime stacks.
- **Comments:** the organization-level Comments API and `@sanity/collaboration` v0.2–0.5 add document-level comments and multi-document panels. The package is MIT licensed.
- **Presence and real-time co-editing** are listed on the pricing page.
- **Releases** are confirmed by the SDK release-state filters, the MCP tool that edits release metadata, and the Studio release permission fixes. Scheduled drafts are on Growth. The drafts/published/release perspectives are UNVERIFIED in detail. The MCP Context endpoint does accept a perspective setting.

## Visual editing and live content

- Presentation tool and Live Preview are on all plans (pricing page).
- **Live API:** 1k connections per dataset and 15-minute retention (pricing page).
- **Visual Editing without React:** `@sanity/astro` v4.0.0 (Nov 16, 2026).
- **Framework kits:** `next-sanity` 13.5 (its Image component applies Studio crop and hotspot), `@sanity/sveltekit` 3.x, and `hydrogen-sanity` 8 (Hydrogen 2026.10).
- Stega Content Source Maps: [UNVERIFIED].

## AI

- **AI features by plan:** Content Agent, Agent Actions and Compute on Free; AI Assist on Growth.
- **Sanity Context:**
  - Knowledge Bases became generally available on Nov 10, 2026 (Context KBs v1.0.0).
  - Context v3.0.0 removed the Studio plugin and added Insights transcripts.
  - The Context MCP endpoint can be scoped by workspace, perspective and semantic search (Nov 3, 2026). This is the semantic-search and embeddings successor.
  - The docs "Ask AI" agent is powered by Context.
- **MCP server v2.43–2.47:** document mutations, schema management, usage tools, batch publishing, release metadata editing, OAuth discovery, and Media Library operations.
- Canvas: not verified [UNVERIFIED].

## Apps, assets and admin

- **App SDK (React) v3.10–3.19:** typed queries, preference hooks, dashboard pagination, user lookups, release filters, OAuth sessions, panels and custom API hosts.
- **Media Library:** release dated 2026-11-12 in the changelog. It is an Enterprise add-on.
- **Access and admin:**
  - Robot tokens can be restricted to an IP allowlist (Nov 27, 2026), and Manage shows when each token was last used.
  - SAML SSO can set profile pictures.
  - Projects and organizations can have logos, and projects can be pinned.
- Functions and Blueprints: [UNVERIFIED]. "Compute" on the pricing page probably refers to Functions.
- Dataset copy, CLI migrations, and image hotspot/crop: [UNVERIFIED], except hotspot/crop, which is confirmed through `next-sanity`.

## Launches Jan 2025 – Dec 2026 (verified window: Oct–Dec 2026 only)

| Date (2026) | Launch                                      |
| ----------- | ------------------------------------------- |
| Nov 10      | Context Knowledge Bases generally available |
| Nov         | Studio 6.22–6.27, preparing for Studio 7    |
| Nov         | Workflows 0.38–0.39                         |
| Oct–Dec     | MCP server 2.43–2.47                        |
| Oct–Dec     | App SDK 3.10–3.19                           |
| Nov 27      | Robot-token IP allowlists                   |
| Nov 16      | Astro 4 with React-free visual editing      |
| Nov 12      | Media Library update                        |

# Contentful

## Pricing and limits (verified: https://www.contentful.com/pricing/)

**Free**

- 2 roles (Admin and Editor) and 2 locales.
- 100K API calls per month and 50GB of CDN bandwidth per month, with no overages.
- 50MB maximum asset upload.
- **Starter Space:** 25 content types, 2 environments and 10k records, with no workflows.

**Premium Spaces: Standard, Enterprise and Templated**

- Enterprise Spaces add embargoed assets, localized workflows, locale-based publishing and connected Spaces.

**Gated entitlements**

- AI Actions, Personalization and Studio.
- Taxonomy and taxonomy localization.
- Multi-space orchestration and custom external references.
- Teams, custom roles and tag-based permissions.
- SSO, SCIM, the User Management API and environment governance.
- Custom domain, static webhook IPs and PCI DSS.
- Dedicated, multi-region and EU-residency infrastructure.
- Custom aliases, Bulk Content Operations and Enterprise Observability.
- Webhook transformations, webhook templates and AWS webhook integrations.
- Timeline, comments on fields, Launch, the Tasks app, and the Forma 36 design system.

**Organization scale:** up to 2,500 spaces on paid plans, up from 750 (changelog, Oct 20, 2026).

## APIs (verified: https://www.contentful.com/developers/docs/references/content-delivery-api/)

- **Content Delivery API:** served from `cdn.contentful.com` (`cdn.eu.contentful.com` for EU data residency).
- **Rate limits:** CDN cache hits are unlimited. Uncached requests are limited to 55 per second by default, or higher on some plans. Over the limit, the API returns 429 with an `X-Contentful-RateLimit-Reset` header.
- **Querying:** filter operators `eq`, `ne`, `match`, `in`, `nin`, `exists`, `lt`, `lte`, `gt`, `gte` and `all`. Pagination is `skip`/`limit` (max 100 per page in the example) or cursor-based.
- **Docs for AI tools:** the docs publish an `llms.txt` and a docs MCP server at `contentful.com/developers/docs/_mcp/server`.
- **GraphQL:** a limit of 40,000 expanded fragment spreads per request took effect Oct 12, 2026.
- **Other APIs:** Preview, Management, Images, GraphQL and Sync are listed on the pricing page.
- **Management API limit:** about 7 requests per second [UNVERIFIED].

## AI and automation (changelog)

- **Content Operations Agent:**
  - Public beta on Oct 20, 2026 for paid plans; generally available on Nov 9, 2026 for Pro plans and above.
  - Builds pages and entries with nested references.
  - Audits content and bulk-applies tags, taxonomy and AI Actions.
  - Bundles content into a release, validates it and schedules it.
  - Changes need human approval.
  - Integrates with Palmata AEO recommendations.
- **AI Suggestions:** a new AI Action type, generally available Nov 9, 2026. AI Actions can also run in bulk.
- **Automations (visual builder):**
  - Triggers, conditions, branching, loops and the "Get many" action.
  - Tag and taxonomy filters and actions (Oct 20, 2026).
  - User filters (created, updated or published by) and free-text and template filters (Nov 17, 2026).
- **Environment Analysis skill:** an MIT-licensed skill for AI coding agents that queries a SQLite snapshot of an environment (Nov 17, 2026). There is also a Claude Code plugin.

## Personalization (formerly Ninetailed)

- **Renames:** Experiences are now called Optimizations (Oct 7, 2026). Groups, changes and variants have new names: Holdout is now "Control group", with a 10% default allocation (Dec 1, 2026).
- **Results:** P2BB ≥95% marks the winning group. Results also cover uplift, Live Events and the Optimization Hub.
- **Optimization SDK:** React Native, Swift and Kotlin (Aug 20, 2026).
- **Optimization Agent:** read-only, works in Slack (Sep 22, 2026).
- **Billing unit:** Monthly Active Profiles (MAPs), with a usage dashboard (Sep 2026) and email alerts at 50%, 75% and 100% (Oct 2026).

## Governance and observability

- **Enterprise Observability:** streams logs to S3, GCS or Azure in roughly 5-minute batches. CDA and GraphQL were already covered; CMA was added Sep 22, 2026 and the Preview API (CPA) in Oct 2026.
- SAML SP certificate rotated (Sep 21, 2026).
- Space search by name or ID (Sep 22, 2026).

## App Framework and Marketplace

- **App Functions:** logs can be retrieved through the Management API (Link Checker entry, Oct 7, 2026).
- **Salesforce apps (Nov 16, 2026):** Marketing Cloud Next and Engagement content sync, a Form Selector, an Asset Selector in Salesforce CMS, and an updated Commerce Cloud connector.
- **Asana app:** a task panel inside entries, with Automations actions.
- UI locations, App Actions and App Events: [UNVERIFIED].

## Not verified this pass

- Studio/Experiences details: Experiences and experience fragments do exist, per the Automations entry.
- Taxonomy details beyond its use in Automations.
- Contentful's MCP server for content: only the docs MCP server is verified.
- Content Source Maps.
- Launch, Releases, Timeline and Compose.

## Launches (verified window: Aug–Dec 2026)

| Date (2026) | Launch                                                                                                    |
| ----------- | --------------------------------------------------------------------------------------------------------- |
| Aug 20      | Mobile Optimization SDKs                                                                                  |
| Sep         | MAPs usage dashboard; Slack Optimization Agent; CMA log streaming                                         |
| Oct         | 2,500 spaces; Automations with tags and taxonomy; CPA log streaming; Content Operations Agent public beta |
| Nov 9       | Content Operations Agent and AI Suggestions generally available                                           |
| Nov         | Salesforce and Asana apps; Environment Analysis skill; Automations user filters                           |
| Dec 1       | Personalization group terminology                                                                         |

# Differentiators and gaps

- **Sanity's strengths:** a code-first Studio, an open-source collaboration package, an agent and MCP stack with a fast release cadence, and a generous free tier.
- **Sanity's weakness:** steep add-on prices ($999 per dataset per month).
- **Contentful's strengths:** depth of enterprise governance and observability, plus native personalization and experimentation.
- **Contentful's weaknesses:** small hard caps on the free tier, and spread-out add-ons and plan gating.

# Sources

- https://www.sanity.io/pricing
- https://www.sanity.io/docs/changelog.md (and the entry links in it)
- https://www.contentful.com/pricing/
- https://www.contentful.com/developers/changelog/
- https://www.contentful.com/developers/docs/references/content-delivery-api/

# Still to check

- **Sanity, Jan–Sep 2026 and all of 2025:** these changelog pages were not read.
- **Sanity docs:** Canvas, Functions/Blueprints, perspectives and Content Source Maps.
- **Contentful, Jan 2025 – Jul 2026:** these changelog pages were not read.
- **Contentful docs:** Studio, Taxonomy, its MCP server, Content Source Maps and the technical limits page.
