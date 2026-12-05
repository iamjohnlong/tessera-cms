The full updated inventory is below; I can't write files, so it's inline. Every item marked "Verified" was read from the URL shown. The few items still unread are labelled **[UNVERIFIED]**.

# Hygraph: feature inventory (verified on 2026-12-05)

## Feature inventory

### Field types (https://hygraph.com/docs/api-reference/schema/field-types)

- **String:** four variants, all queried the same way: Single line, Multi line, Markdown (MDX-capable), and Slug. A slug is generated from a template and can reference a related model's field with dot notation (changelog, Aug 2026).
- **Rich Text:** returns `raw` (a Slate AST called RichTextAST), `html`, `markdown` and `text`. `json` is also available when embeds are enabled. The editor supports headings, links, tables, images and lists. A Rich Text field that allows multiple values cannot be required.
- **Number, date and other scalars:**
  - Integer
  - Float
  - Boolean: `null` by default.
  - Date: ISO 8601.
  - DateTime: stored as an ISO 8601 UTC string.
  - JSON
- **Asset:** a reference to the system Asset model.
- **Color:** `{hex, rgba{r,g,b,a}, css}`.
- **Location:** `{latitude, longitude, distance(from: LocationInput)}`, with distance in metres.
- **Enumeration:** can be multi-value, but a multi-value enum cannot be required.
- **Taxonomy:** a hierarchical set of nodes. Queries return `value` and `path[]`.
- **Reference:**
  - One-way: 1:1 or 1:n. Two-way: 1:1, 1:n, n:1 or n:m.
  - Union references are always two-way.
  - Cardinality cannot be changed after creation (https://hygraph.com/docs/api-reference/management-sdk/management-sdk-methods-reference).
- **Components:** basic (single or multiple) and modular, which is a union of components.
- **Remote fields:** GraphQL or REST, with HTTP GET or POST. Query templates can use handlebars `{{doc.field}}` values from the entry, and `{{!cast=int}}` forwards a value with its raw type instead of as a string.
- **Field visibility:** Read/Write, Read Only, Hidden (still usable by slug templates) or API Only. This is not a security control.
- **Field settings** (from the Management SDK reference):
  - `isRequired` (changing it to true needs a `migrationValue` for existing empty entries), `isUnique`, `isList`, `isTitle`, `initialValue`, `migrationValue`, `isVariantEnabled`.
  - `formRenderer` (`GCMS_SINGLE_LINE`, `GCMS_MULTI_LINE`, `GCMS_SLUG`, `GCMS_MARKDOWN`), `tableRenderer`, `formExtension`, `tableExtension`, `formConfig`.
  - A unique field cannot also have an initial or migration value.
  - Reserved field names: `createdAt`, `createdBy`, `documentInStages`, `history`, `id`, `locale`, `localizations`, `publish`, `publishedAt`, `publishedBy`, `status`, `updatedAt`, `updatedBy`, `versions`.
- **Validation and editorial features (changelog):**
  - Validations include regex pattern, character count and range (AI output is checked against them, Oct 2026).
  - Relation and union fields can have editorial rules (minimum or maximum linked entries). These only show warnings in Studio and are not enforced by the API (Jun 2026).

### Filtering (https://hygraph.com/docs/api-reference/content-api/filtering)

- **ID:** `id`, `_not`, `_in`, `_not_in`, `_starts_with`, `_not_starts_with`, `_ends_with`, `_not_ends_with`, `_contains`, `_not_contains`.
- **String:** exact match (implied), `_not`, `_in`, `_not_in`, `_starts_with`, `_not_starts_with`, `_ends_with`, `_not_ends_with`, `_contains`, `_not_contains`.
- **Int, Float, Date and DateTime:** `_not`, `_in`, `_not_in`, `_lt`, `_gt`, `_lte`, `_gte`.
- **Boolean:** `field`, `_not`.
- **Array (multi-value) fields:** `_contains_all`, `_contains_none`, `_contains_some`.
- **References (not unions):**
  - `_every`, `_some`, `_none`.
  - Null checks: `field: null` (nothing connected) and `field: {}` (something connected).
- **Unions:** `_empty`, `_some`, and a direct match by type, e.g. `{Testimonial:{...}}`. Nested unions are supported.
- **Basic components:**
  - Multi-value: `_every`, `_some`, `_none`.
  - Single: direct match, or `{}` for empty.
- **Modular components:** `_empty`, `_some`, and direct match; nested filtering works.
- **Enum:** `_not`, `_in`, `_not_in`.
- **Taxonomy:** `_not`, `_in`, `_not_in`, `_contains_all`, `_contains_some`, `_contains_none`, `_descendants_of`.
- **Asset:** `_not`, `_in`, `_not_in`, `_lt`, `_gt`, `_lte`, `_gte`, `_every`, `_some`, `_none`.
- **JSON:**
  - `_value_recursive`: exact match on any value, ignoring keys.
  - `_json_path_exists`: Postgres jsonpath, e.g. `$[*].items.qty ? (@ > 5)`.
- **Logic and other arguments:**
  - `AND`, `OR` and `NOT` can be nested.
  - `locales:[...]` and `stage:` arguments.
  - `documentInStages_every`, `_some` and `_none` filter on which stages an entry exists in.
  - `compareWithParent{outdated_to:true}` finds entries whose published version is older than the draft (compares `updatedAt`).
- **Cannot be filtered:** Rich Text (including inside components), multi-value fields, colors and coordinates.

### Queries and pagination (https://hygraph.com/docs/api-reference/content-api/pagination)

- Pagination arguments are `first`, `last`, `skip`, `before` and `after`. `first` cannot be combined with `before`, nor `last` with `after`.
- Page size is 10 by default and 100 at most for projects created after 14-06-2022. Older projects default to 100 with a maximum of 1000.
- Nested relations accept the same pagination arguments.
- Each model has a Relay connection, e.g. `postsConnection`, returning `edges{cursor,node}` and `pageInfo{hasNextPage, hasPreviousPage, startCursor, endCursor, pageSize}`.
- The pagination limits can be read through the Management API: `viewer.project.defaultPaginationSize` and `maxPaginationSize`.

### Mutations (https://hygraph.com/docs/api-reference/content-api/mutations)

- Every model gets these mutations generated: `create`, `update`, `delete`, `upsert`, `publish`, `unpublish`, `updateMany…Connection`, `deleteMany…Connection`, `publishMany…Connection`, `unpublishMany…Connection`.
- `update`, `upsert` and `delete` take `where` with any unique field. `upsert` needs both `create` and `update` inputs.
- Nested operations on relations: `create`, `connect`, `update`, `upsert`, `disconnect`, `delete`, `set`.
- Using a Permanent Auth Token for mutations is recommended over opening public permissions.

### Stages, publishing and versions (https://hygraph.com/docs/api-reference/content-api/content-stages)

- Stages:
  - `DRAFT` and `PUBLISHED` are system stages and cannot be edited or deleted.
  - Custom stages need a paid plan (up to 5 on Enterprise) and have a display name, API ID, color and description. Stages are configured per environment.
  - Every entry always exists in DRAFT. All mutations except publish and unpublish change only the DRAFT version.
- Publishing:
  - `publishX(where, to:[Stage], locales, publishBase=true, withDefaultLocale=true)`.
  - `unpublishX(where, from, locales, unpublishBase)`.
- Versions:
  - Each publish creates a version, available through the `history{id,stage,revision,createdAt}` field.
  - `xVersion(where:{id,revision,stage})` returns a JSON snapshot of the entry in `data`.
  - Retention is a minimum of 30 days on paid plans per this page; pricing lists 14 days on Growth and up to 365 on Enterprise.

### Localization (https://hygraph.com/docs/api-reference/content-api/localization)

- Localization is set per field. The `locales:[en,de]` argument returns locales in a left-to-right fallback order.
- The `gcms-locales` header does the same and accepts a list for fallback.
- `localizations(includeCurrent:true)` returns all locale versions of an entry.
- There is a default locale, and locales are configured per environment.
- Localized publishing is controlled with `locales` and `publishBase`.
- Studio can copy a field value from the default locale to all other locales (Jul 2026).

### Scheduling and releases (Enterprise) (https://hygraph.com/docs/developer-guides/content/scheduled-publishing)

- Schedule a single entry to publish or unpublish, choosing the stage, date, time, timezone and locales, plus any related entries.
- Releases group entries under a name and description. Pending DRAFT changes are included when a release runs.
- The schedule view filters by All, Completed, Failed or Pending, and shows failure details.
- Limits: 50 pending releases, 50 items per release, and 200 pending scheduled items per environment.

### Workflows (Enterprise, up to 10) (https://hygraph.com/docs/developer-guides/project/content-workflows)

- A workflow applies to chosen models, has Start and End steps, and can name roles allowed to override it.
- Each step has a name, color, description, role access, PAT access, an edit or no-edit setting, a "Return to" step, and "Publish to" stages.
- Publishing happens automatically when an entry enters a step with "Publish to" set; moving and publishing is a single atomic operation. Publishing can also be scheduled from a step.
- AI agents can be workflow steps.
- Moving to a step can trigger a webhook ("Transition Step" action, payload includes `workflowStep`).
- Workflows add restrictions on top of permissions; they never grant extra access.

### Variants and Segments (Enterprise) (https://hygraph.com/docs/developer-guides/schema/variants)

- Variant support is enabled per field; unique fields and custom app fields are not supported.
- Segments are a system model with up to 500 per project. Each entry can have up to 30 variants, each linked to one or more segments.
- Variants count toward the entry limit.
- Variants are published separately from the main entry, and only after the main entry is published. Updates do not flow between the main entry and its variants.
- Live preview works for variants. Hygraph only stores the variants; it does not choose which one to show.

### Caching and limits

**Caching** (https://hygraph.com/docs/api-reference/basics/caching):

- All responses are cached at about 190 edge locations.
- Regular endpoint `{region}.hygraph.com/v2/{project}/{env}`:
  - Eventually consistent, with read-after-write within the same edge location.
  - Any mutation invalidates the whole cache; global propagation takes up to 30 seconds.
  - Studio no longer shows this endpoint.
- High-performance endpoint `{region}.cdn.hygraph.com/...`:
  - Runs on Fastly Compute and invalidates by model and stage.
  - In three cases it invalidates per entry: a single-entry query by `id`, single reference fields (also nested), and queries filtered only on unique, non-localized fields such as a slug.
  - Serves stale cached content for at least 24 hours if the API is down (`stale-if-error`).
- GET requests are recommended so browsers can cache them.

**Limits** (https://hygraph.com/docs/api-reference/basics/api-limits):

| Limit                                                       | Hobby         | Growth        | Enterprise                           |
| ----------------------------------------------------------- | ------------- | ------------- | ------------------------------------ |
| Request size (query / mutation)                             | 10 KB / 30 KB | 15 KB / 70 KB | 20 KB / 80 KB (413 error above this) |
| Uncached requests per second                                | 5             | 25            | 500                                  |
| Concurrent operations per environment (queries / mutations) | 10 / 5        | 30 / 10       | 60 / 20 (429 error)                  |

- Cached requests are not limited.

### Webhooks (https://hygraph.com/docs/api-reference/basics/webhooks)

- Configured per environment, using POST, PUT, DELETE or GET.
- Triggers can be filtered by:
  - Model, including Asset.
  - Stage, including custom stages.
  - Action: Create, Update, Delete, Publish, Unpublish, Transition Step.
  - Source: a specific PAT, a project member, or the public API.
- Delivery times out after 3 seconds and is retried 4 times (5 attempts in total). Delivery can be delayed by minutes.
- Payload:
  - Always `{operation, data{__typename,id,stage}}`.
  - With "include payload" on, also the non-localized fields, the IDs of related entries, and a `localizations[]` array.
  - Create, update and delete send the draft; publish and unpublish send the published version.
- Asset uploads move through these statuses: `ASSET_CREATE_PENDING`, `ASSET_UPLOAD_COMPLETE`, `ASSET_UPDATE_PENDING`, `ASSET_ERROR_UPLOAD`.
- Signing:
  - Requests carry a `gcms-signature: sign=…, env=…, t=…` header.
  - The signature is HMAC-SHA256 (base64) of `JSON.stringify({Body, EnvironmentName, TimeStamp})`.
  - `@hygraph/utils` provides `verifyWebhookSignature`.

### Permissions (https://hygraph.com/docs/getting-started/access-and-permissions/content-api-permissions)

- Seven actions: Read, Read versions, Create, Update, Delete, Publish, Unpublish.
- They apply to unauthenticated (public) requests, PATs and custom roles, with up to 50 content permissions per environment.
- Scope:
  - All models or one model.
  - Locales.
  - From and To stages, e.g. a role that can publish to QA but not to PUBLISHED.
  - Environment: content permissions are per environment; Management API permissions apply to the whole project.
- Conditions are JSON `where` clauses that limit a permission to matching entries. They cannot use localized fields and are not updated automatically when the schema changes.
- Management permissions are fine-grained, e.g. "Can see project settings", "Can see environment switcher" and "Can see apps section" (changelog, Jul–Aug 2026).
- Workflows can also grant PAT access per step.

### Environments (https://hygraph.com/docs/api-reference/basics/environments)

- An environment is cloned from another with its content, and each has its own endpoint `/v2/{project}/{alias}`.
- Promotion means renaming the clone to `master`; the old master is renamed rather than deleted.
- Webhooks, locales, stages and content permissions are all configured per environment.

### Schema as code

- **Management SDK** (https://hygraph.com/docs/api-reference/management-sdk/management-sdk-methods-reference):
  - Methods include `createModel`, `updateModel` (rename via `newApiId`, which updates all references), `deleteModel`, `createSimpleField`, relational fields, remote sources, enumerations and components.
  - Sidebar elements can be managed; the system ones are `INFORMATION`, `STAGES`, `LOCALIZATIONS`, `VERSIONS`, `PREVIEW_URLS`, `RELEASES`, `CONTENT_WORKFLOWS`, `VARIANTS`.
  - Changes are applied as batch migrations.
- **CLI** (beta, 2026-12-02):
  - The schema is described in a TypeScript `hygraph.config.ts`.
  - Commands export an existing project, produce a plan, and apply it.
  - It refuses to apply an outdated plan and needs confirmation before deleting content.
  - One schema can be shared across projects.
  - It covers schema only, not content or webhooks.
- **Schema Import** (Aug 2026): copy models, components, remote sources, enums and taxonomies from another project or template. Name clashes are resolved by renaming the incoming item.

### Remote sources and federation (https://hygraph.com/docs/developer-guides/remote-data/remote-sources)

- Source types: Custom, commercetools or Commerce Layer (both with OAuth client-credentials setup), over REST or GraphQL.
- Settings: base URL, headers, a type prefix, and a debug mode.
- GraphQL sources support introspection by GET or POST, with a separate URL and headers if needed.
- REST sources map responses to custom types written in SDL; nested types and custom input types are allowed.
- Remote sources per plan: 0 on Hobby, 1 on Growth, up to 10 on Enterprise. If a remote origin fails, the high-performance endpoint serves cached data (`stale-if-error`).

### App Framework (https://hygraph.com/docs/app-framework)

- Apps can add field elements (with list and table renderers), sidebar elements and page elements.
- They have install and configuration flows, app tokens exchanged from a setup code, and permissions that can hide critical resources or keep them after uninstall.
- SDK: `@hygraph/app-sdk` and `@hygraph/app-sdk-react`.
  - `useFieldExtension`, `useFormSidebarExtension`, `useApp`.
  - `openDialog`, `showToast`, `openAssetPicker`.
  - `subscribeToFormState`, `subscribeToFieldState`.
- There is a public Marketplace.
- Integrations: DeepL, Imgix, AWS S3, Aprimo.

### Studio UX

- **Content views** (https://hygraph.com/docs/developer-guides/content/content-views): a default view per model, custom saved views (columns plus filters) that can be reordered, and view groups.
- **From the changelog:**
  - CmdK command menu.
  - Copy an entry into another project (Sep 2026).
  - Content Freeze to block changes during critical windows (Jun 2026).
  - Commenting and assignment on all plans.
  - Version comparison that can show only the edits.
  - Live preview that jumps to the matching field when you click the preview.
  - Click to Edit (Dec 2025).
  - Preview URL templates.
  - Project picture.
  - Analytics page.

### Assets

- Endpoints cover upload, update, delete, publish, localized assets and assets embedded in rich text.
- Transformations: resize, format conversion, chaining and aliases.
- Safeguards: no transformations of source images above 100 megapixels, and a rate limit on generating new transforms (per environment).
- Upload size: 50 MB on Hobby, 200 MB on Growth, up to 5 TB on Enterprise. Storage is unlimited.

### AI (https://hygraph.com/docs/hygraph-ai/ai-agents)

- **AI Assist:** on all plans, with an AI token budget of 100k on Hobby, 300k on Growth and 2M+ on Enterprise.
- **Agents** (Enterprise, roughly $10k a year as an add-on):
  - Types: SEO & GEO Expert (posts a report as a comment), Translator (with glossaries), and Summarizer.
  - Triggered manually (up to 50 entries per run) or by a workflow step.
  - Each run ends in a read-only review with a field-by-field diff to approve or revert.
  - Agents cannot delete entries or change the schema.
- **AI guidelines** shape agent output.
- **MCP server:**
  - Available as a Claude connector, using your login and permissions.
  - Read-only tokens can be issued.
  - Can trigger agents.

### Plans and limits (https://hygraph.com/pricing)

The same numbers as in my previous reply:

- Entries 1k / 10k / 1M+
- API calls 500k / 1M / 50M
- Asset traffic 100 GB / 500 GB / 25 TB
- Seats 3 / 10 / 200
- Models 20 / 40 / 500
- Components 10 / 20 / 150
- Locales 2 / 3 / 80 (extra locales $150 a month each)
- Environments 1 / 2 / 10
- Webhooks 5 / 10 / 100
- API tokens 3 / 5 / 30
- Custom roles: Enterprise only, up to 30
- Enterprise only: SSO, multi-tenancy, audit logs (90 days), backups, read replicas, custom database indexes, 34 dedicated regions, 99.95% SLA
- Price: Growth from $199 a month; Enterprise $32k–$300k a year

### [UNVERIFIED] — I did not read these pages

- SSO providers and audit-log contents.
- Exact parameters of the asset transformation URL API.
- Click to Edit internals.
- Rich Text embed details.

## Standout features and gaps

- **Standouts:**
  - Fine-grained edge caching (per model and stage, sometimes per entry) with a 24-hour stale fallback.
  - Remote sources over REST or GraphQL, including typed SDL mapping for REST.
  - Condition-based permissions written as `where` clauses.
  - `documentInStages` and `compareWithParent` filters for stage-aware queries.
  - Postgres jsonpath filters on JSON fields.
  - Atomic publish-on-move workflows.
  - AI agents gated behind human review.
  - A schema CLI with plan and apply.
  - Variants and segments, and cross-project entry copy.
- **Gaps:**
  - Several field types cannot be filtered (Rich Text, multi-value fields, colors, coordinates).
  - Pagination is capped at 100 per page.
  - Relation editorial rules are not enforced by the API.
  - Permission conditions cannot use localized fields.
  - Environment promotion is just a rename.
  - Webhooks can lag by minutes.
  - Low limits on the cheaper plans; scheduling, workflows and variants are Enterprise only.
  - The CLI is beta and schema-only.

## Sources

- https://hygraph.com/pricing
- https://hygraph.com/docs/changelog
- https://hygraph.com/blog/cli
- https://hygraph.com/docs/api-reference
- https://hygraph.com/docs/api-reference/schema/field-types
- https://hygraph.com/docs/api-reference/content-api/filtering
- https://hygraph.com/docs/api-reference/content-api/mutations
- https://hygraph.com/docs/api-reference/content-api/localization
- https://hygraph.com/docs/api-reference/content-api/content-stages
- https://hygraph.com/docs/api-reference/content-api/pagination
- https://hygraph.com/docs/api-reference/basics/caching
- https://hygraph.com/docs/api-reference/basics/api-limits
- https://hygraph.com/docs/api-reference/basics/webhooks
- https://hygraph.com/docs/api-reference/basics/environments
- https://hygraph.com/docs/getting-started/access-and-permissions/content-api-permissions
- https://hygraph.com/docs/developer-guides/remote-data/remote-sources
- https://hygraph.com/docs/developer-guides/project/content-workflows
- https://hygraph.com/docs/developer-guides/content/scheduled-publishing
- https://hygraph.com/docs/developer-guides/content/content-views
- https://hygraph.com/docs/developer-guides/schema/variants
- https://hygraph.com/docs/api-reference/management-sdk/management-sdk-methods-reference
- https://hygraph.com/docs/app-framework
- https://hygraph.com/docs/hygraph-ai/ai-agents

### Critical Files for Implementation

- `local://research-hygraph.md` — save this inventory here; I couldn't write it from this session.
