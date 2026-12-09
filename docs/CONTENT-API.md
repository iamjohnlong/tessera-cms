# GraphQL Content API

Every environment serves its content over GraphQL. The schema is generated from the environment's models and changes as soon as a schema change is applied.

## Endpoint and tokens

- **Endpoint:** `POST {CONVEX_SITE_URL}/graphql` (the Studio shows the full URL under **Settings → API tokens**). `GET` with `query`, `variables` and `operationName` URL parameters works too.
- **Token:** create one under **Settings → API tokens** and send it as `Authorization: Bearer tsr_…`. A token belongs to one environment, reads the stages it's given, and can create, update, delete or publish content when it has those permissions. The secret is shown once; the Studio keeps only its first characters. Revoking a token takes effect immediately. A token can also follow a custom role's [content rules and field access](./PERMISSIONS.md): entries it can't read are left out of results (so a page can come back short), and hidden fields are `null` in GraphQL and absent from REST.
- **Aliases:** a token can follow an environment alias such as `production` instead of one environment; it then reads whatever environment the alias points at, also after a promotion or roll back. See [Environments](./ENVIRONMENTS.md#aliases-and-promotion).
- **CORS:** any origin may call the API; it never uses cookies.

```bash
curl "$CONVEX_SITE_URL/graphql" \
  -H "Authorization: Bearer $TESSERA_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"query":"{ posts(first: 5, orderBy: publishedOn_DESC) { id title slug } }"}'
```

## Public access without a token

Under **Settings → Public API**, someone with _Change settings_ can make models of an environment readable by anyone, each in the stages chosen (usually PUBLISHED only). A request without a token names the project by its slug, and optionally the environment by API ID or [alias](./ENVIRONMENTS.md#aliases-and-promotion) (the primary one otherwise), as URL parameters or headers:

```bash
curl "$CONVEX_SITE_URL/graphql?project=demo&environment=main" \
  -H "Content-Type: application/json" \
  -d '{"query":"{ posts(first: 5) { title slug } }"}'
curl "$CONVEX_SITE_URL/rest/v1/posts?project=demo"
# or: -H "X-Tessera-Project: demo" -H "X-Tessera-Environment: main"
```

Such a request is read-only. Its GraphQL schema and OpenAPI document contain only the public models: other models, references to them, the asset library queries and mutations aren't there. A stage that isn't public for a model answers `FORBIDDEN`, a model that isn't public is unknown (REST: `NOT_FOUND`), REST `populate` leaves references to non-public entries as ids, and mutations or REST writes answer `UNAUTHENTICATED` (401). With nothing public, every tokenless request answers 401 as before. Changes are recorded in the audit log.

## Limits

Every GraphQL, REST and MCP request counts against a rate limit: its token's, or for public requests its client IP's (`CF-Connecting-IP`, `X-Real-IP`, or the last `X-Forwarded-For` entry, which the proxy in front of the deployment adds). Past the limit the API answers HTTP **429** with a `Retry-After` header (seconds) and the code `RATE_LIMITED`. GraphQL requests also have a size cap (HTTP 413, `REQUEST_TOO_LARGE`) and a nesting cap (HTTP 400, `QUERY_TOO_DEEP`; introspection fields don't count). Each limit is an environment variable of the Convex deployment (`npx convex env set NAME value`), read on every request:

| Variable                    | Default  | Meaning                                                                                                         |
| --------------------------- | -------- | --------------------------------------------------------------------------------------------------------------- |
| `TESSERA_RATE_LIMIT_TOKEN`  | `600`    | Requests per minute per API token (a token bucket: up to a minute's worth at once). `0` turns it off.           |
| `TESSERA_RATE_LIMIT_PUBLIC` | `120`    | Requests per minute per client IP without a token. `0` turns it off.                                            |
| `TESSERA_MAX_REQUEST_BYTES` | `100000` | The largest GraphQL request: the POST body, or the GET URL. `0` turns it off.                                   |
| `TESSERA_GRAPHQL_MAX_DEPTH` | `10`     | How deeply a query may nest fields (`posts { author { name } }` is 3), through fragments too. `0` turns it off. |

Sign-in attempts are limited per user by Convex Auth's password component (5 attempts, then one a minute); the Studio shows `RATE_LIMITED` with the wait.

## Caching

`GET` reads are cacheable: published, tokenless reads carry `Cache-Control: public, s-maxage=…`, a strong `ETag` (send it back as `If-None-Match` for a `304`), and surrogate keys (`Surrogate-Key`, `Cache-Tag`) that Tessera purges when the content changes. Drafts, previews, mutations and `POST` requests are never cached. See [CACHING.md](./CACHING.md) for the rules, the keys and the optional edge Worker.

## Queries

For a model `Post` (plural `Posts`):

| Field                                                         | Returns                                            |
| ------------------------------------------------------------- | -------------------------------------------------- |
| `post(where: PostWhereUniqueInput!, stage, locales, release)` | One entry by `id` or by a unique field, or `null`. |
| `posts(where, orderBy, first, skip, stage, locales, release)` | A page of entries.                                 |

A singleton `Settings` gets one field, `settings(stage, locales, release)`.

- **`release`** reads the stage as it will be once that release runs (the [release perspective](./PUBLISHING.md#release-perspective)): its publishes read from the draft, its unpublishes are hidden. It needs a token that can read `DRAFT`.
- **`stage`** defaults to the token's default stage: `DRAFT` for preview tokens, `PUBLISHED` otherwise. The token must be allowed to read the stage. The `Stage` enum lists every stage of the environment, custom stages like `QA` included (see [Stages](./PUBLISHING.md#stages)).
- **`locales`** is the fallback chain, e.g. `locales: [de, en]`; a localized field takes its value from the first locale that has one. It defaults to the environment's default locale and its fallbacks. Locale codes with `-` are written with `_` (`pt_BR`).
- **`first`** defaults to 25 and is capped at 100; `skip + first` can't exceed 1,000.
- **`orderBy`** takes `createdAt`, `updatedAt`, `publishedAt` or any filterable field, with `_ASC` or `_DESC`. The default is `updatedAt_DESC`, or with a [`_search`](#filters) filter the best matches first.
- **`segments`** (once a model has [variants](./VARIANTS.md)) is the reader's segments by API ID, most specific first: entries with a published variant for one of them show its values. Entries of models with variants also have `variant` (the variant shown) and `variants(segments:)`.

Every entry has `id`, `createdAt`, `updatedAt`, `publishedAt`, `stage`, `locale`, `localizations` and `documentInStages`, plus its fields:

| Field type                                      | GraphQL type                                                                                          |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| String, Text, Markdown, Slug, Email, URL, Color | `String`                                                                                              |
| Integer, Float, Boolean                         | `Int`, `Float`, `Boolean`                                                                             |
| Date, Date & time                               | `Date` (`YYYY-MM-DD`), `DateTime` (ISO 8601, UTC)                                                     |
| JSON                                            | `Json`                                                                                                |
| Location                                        | `Location { latitude longitude }`                                                                     |
| Rich text                                       | `RichText { json html markdown text }`; with embeds `<Model><Field>RichText`, which adds `references` |
| Enumeration                                     | the enumeration's enum type                                                                           |
| Reference, Component                            | the target type, or a union `<Model><Field>Union` when several are allowed                            |
| Asset                                           | `Asset`                                                                                               |
| Taxonomy                                        | `TaxonomyTerm { id apiId name taxonomy parent ancestors path }`                                       |
| Remote data                                     | the source's prefixed type, e.g. `ShopProduct` (fetched, see [Remote content](./REMOTE-CONTENT.md))   |
| External reference                              | `<Prefix><Type>Reference { id source type label record }`; `record` is fetched by id                  |

List fields are lists. Fields are nullable, since drafts may lack required values. [Conditional fields](./SCHEMA.md#conditional-fields) are returned as stored, whether their condition shows them in the Studio or not.

A [taxonomy](./TAXONOMIES.md#taxonomies-mod-07-ft-17) field returns its terms: `name` follows `locales`, `path` is the term apiIds from the root down (`tech/web/frontend`). Writes take term apiIds or ids. Entries of a [hierarchical](./TAXONOMIES.md#hierarchies-mod-16) model also have `parent`, `children` (in order), `ancestors` (top level first, for breadcrumbs) and `path` (`/docs/guides/install`, from the slugs, in the stage read). Entries are moved in the tree in the Studio; the Content API reads the structure but doesn't change it.

**Components** return their component type (or the field's union) with an `id: ID!`: the item's stable id, the same in every locale. Translated components read like the rest of the entry: in a shared block list, each block's localized fields follow `locales` field by field; a localized block list is the first locale in `locales` that has blocks. With `locales: [de, en]`, a page whose second block has no German heading yet:

```graphql
{
  page(where: { slug: "home" }, locales: [de, en]) {
    blocks {
      ... on Hero {
        id
        heading
      }
    }
  }
}
```

```json
{
  "blocks": [
    { "id": "cmp_k3j9x0abc123", "heading": "Willkommen" },
    { "id": "cmp_7fz1m2qq0d9w", "heading": "Our story" }
  ]
}
```

REST returns the same items as `{ "id", "component", "data" }`, and writes take them back in that shape; see [Translating components](./LOCALIZATION.md#translating-components).

**Rich text** is a ProseMirror JSON document (`json`), also rendered as `html`, `markdown` (with GitHub tables) and plain `text`. Documents may hold paragraphs, headings 1–6, bold, italic, underline, strikethrough, inline code, links (to http(s) and mailto addresses, or paths starting with `/`, `#` or `?`), lists, quotes, code blocks, horizontal rules, line breaks and tables; writes with anything else are rejected. A rich text field can allow **embedding entries** of chosen models (Schema → field → Embeddable models): an embed is `{ "type": "embed", "attrs": { "entryId": "…" } }`, and the field's `references` resolves the embedded entries in the stage and locales being read. `html` and `markdown` leave embeds out; render them with `richTextToHtml(json, { renderEmbed })` from `@tessera/client`.

## Assets

Files live in each environment's asset library (**Assets** in the Studio): upload by dropping, pasting or choosing files, or import one from a URL. A file that's already in the library (same SHA-256) isn't stored again; the existing asset is used. Image sizes are read from the file, and the Studio stores a tiny blurred preview (`lqip`) and the dominant color. Alt text and titles are per locale; a **focal point** (click the image in the asset's details) sets where crops center. Asset fields can be limited to file types (`image/*`, `application/pdf`, …), which the API enforces. Assets aren't staged: every stage reads the same library. Folders, tags, usage, replacing files and private assets: [ASSETS.md](./ASSETS.md).

```graphql
{
  post(where: { slug: "hello" }) {
    coverImage {
      url(transform: { width: 1200, height: 630, format: WEBP })
      alt
      width
      height
      lqip
      dominantColor
      focalPoint {
        x
        y
      }
    }
  }
  assets(
    kind: IMAGE
    where: { folder: "Marketing/Banners", tags_contains_some: ["hero"] }
    first: 10
  ) {
    id
    fileName
    folder
    tags
    private
    url
  }
  asset(where: { id: "…" }) {
    fileName
    mimeType
    size
  }
}
```

`Asset` has `id`, `fileName`, `mimeType`, `kind` (`IMAGE`, `VIDEO`, `AUDIO`, `DOCUMENT`, `OTHER`), `size` (bytes), `width`, `height`, `alt` and `title` (in the first requested locale that has one), `lqip`, `dominantColor`, `focalPoint`, `createdAt`, `folder` (the library folder's path, like `Marketing/Banners`; null in the root), `tags`, `private` and `url`.

**Asset URLs.** `url` is the asset's stable URL, `{CONVEX_SITE_URL}/assets/{id}/{fileName}`: it redirects to the current file, so it keeps working when the file is replaced (cacheable for 5 minutes, `Surrogate-Key: a:{id}`). For a **private** asset (`private: true`), token reads get a signed URL instead, `{CONVEX_SITE_URL}/assets/signed/{id}/{fileName}?exp=…&sig=…`, valid for 15 minutes (`TESSERA_ASSET_URL_TTL_SECONDS`); transforms of private images are signed the same way. Tokenless reads never see private assets: their asset fields are `null`, and REST `populate` gives `null`.

**Asset filters.** `assets(where: …)` takes `folder` (a folder path; `""` for files outside folders) and `tags_contains_some` (assets with any of the tags), together with `kind`, `first` and `skip`. REST `populate` adds `folder`, `tags` and `private` to expanded assets.

**Image transforms.** `url(transform: { width, height, fit, format, quality, dpr, blur })` returns a signed [imgproxy](https://imgproxy.net) URL: `fit` is `COVER` (crop to fill, around the focal point; the default), `CONTAIN` or `STRETCH`; `format` is `WEBP`, `AVIF`, `JPG` or `PNG`. Tessera doesn't process images itself. Run imgproxy with a key and salt and set them on the Convex deployment:

```bash
docker run -p 8080:8080 -e IMGPROXY_KEY=$KEY -e IMGPROXY_SALT=$SALT ghcr.io/imgproxy/imgproxy
npx convex env set IMGPROXY_URL https://img.example.com
npx convex env set IMGPROXY_KEY $KEY      # hex
npx convex env set IMGPROXY_SALT $SALT    # hex
# Optional: where imgproxy reaches the deployment's files, when that differs from their public
# URL (e.g. http://host.docker.internal:3210 for a local backend; imgproxy then also needs
# IMGPROXY_ALLOW_PRIVATE_SOURCE_ADDRESSES=true and IMGPROXY_ALLOW_LOOPBACK_SOURCE_ADDRESSES=true).
npx convex env set IMGPROXY_SOURCE_URL http://host.docker.internal:3210
```

Without these settings, and for SVGs and files that aren't images, `url` returns the original file whatever the transform. Signed URLs can't be altered: imgproxy answers 403 to a changed size.

## Mutations

Tokens with write permissions (**Settings → API tokens**: create, update, delete, publish) can change content. Mutations go by `POST` only, write as the token (the audit log and webhooks show `token:<id>`), and validate exactly like the Studio. Every model gets:

| Mutation                                                                       | Needs            | Returns                                                                                    |
| ------------------------------------------------------------------------------ | ---------------- | ------------------------------------------------------------------------------------------ |
| `createPost(data, locale)`                                                     | create           | the new draft                                                                              |
| `updatePost(where, data, locale)`                                              | update           | the draft                                                                                  |
| `upsertPost(where, upsert: { create, update }, locale)`                        | create or update | the draft                                                                                  |
| `deletePost(where)`                                                            | delete           | the last draft; the entry moves to the trash ([soft delete](./CONTENT-LIFECYCLE.md#trash)) |
| `publishPost(where, locales, to)`                                              | publish          | the entry in `to` (`PUBLISHED` by default)                                                 |
| `unpublishPost(where, locales, from)`                                          | publish          | the draft                                                                                  |
| `schedulePublishPost(where, locales, to, at)`                                  | publish          | `{ id action stage locales runAt status }`                                                 |
| `scheduleUnpublishPost(where, locales, from, at)`                              | publish          | `{ id action stage locales runAt status }`                                                 |
| `updateManyPosts`, `deleteManyPosts`, `publishManyPosts`, `unpublishManyPosts` | as above         | `{ count, failed { id code message } }`                                                    |

Singletons have `upsert…`, `delete…`, `publish…`, `unpublish…`, `schedulePublish…` and `scheduleUnpublish…` without `where`.

- **`at`** is when a scheduled publish or unpublish runs: an ISO-8601 date-time in UTC, in the future. It runs as the token, which must still exist and be allowed to publish then (see [Scheduling](./PUBLISHING.md#scheduling)).
- **`where`** names one entry by `id` or a unique field, in the draft (or in `from` for unpublishing). Several drafts can share a unique value until they're published; then use `id`.
- **`to` / `from`** take any stage but `DRAFT`, custom stages included; unique fields are checked in that stage. The token must be able to read it.
- **`data`** holds field values by apiId. Fields left out keep their value; `null` clears one. Localized fields are written in `locale` (the default locale when left out). Reference and asset fields take ids; rich text, component, location and JSON fields take the same JSON the queries return, with components as `{ "id": "cmp_…", "component": "Hero", "data": { … } }`: `id` is optional for new items and should be sent back for existing ones, so their translations stay attached ([Translating components](LOCALIZATION.md#translating-components)). In a shared block list, the localized fields inside the blocks are written in `locale` too, and the other locales' translations stay with their blocks. A slug left empty is filled from its source field.
- **Batches** change at most 50 entries that match `where` (`first` lowers that). Each entry succeeds or fails on its own, and a failed one is left unchanged.
- **Reading the result** needs read access to the stage it comes from, so a writing token must be able to read drafts.
- **Errors** carry the reason in `extensions.code`: `VALIDATION_FAILED` (with `details.errors`, one per field path), `UNIQUE_VIOLATION`, `SINGLETON_EXISTS`, `CONTENT_FROZEN` (a content freeze blocks the change; see [CONTENT-LIFECYCLE.md](./CONTENT-LIFECYCLE.md#content-freeze)), `NOT_FOUND`, `FORBIDDEN`.

```graphql
mutation {
  createPost(data: { title: "Hello", author: "j97…", category: Guides }) {
    id
    slug
  }
  publishPost(where: { slug: "hello" }) {
    stage
    publishedAt
  }
}
```

The playground runs mutations too, once per run, as you and with your permissions.

## REST API

The same content, permissions and validation, as plain JSON over `{CONVEX_SITE_URL}/rest/v1`. Collections are named like the GraphQL list fields (`posts`); a singleton answers at its own name (`siteSettings`).

| Request                                                            | Does                                                                                               |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `GET /posts`                                                       | lists entries: `where` (JSON with the GraphQL where keys), `orderBy`, `first`, `skip`              |
| `GET /posts/{id}`                                                  | reads one entry                                                                                    |
| `POST /posts`                                                      | creates a draft from the body's fields (201)                                                       |
| `PATCH /posts/{id}`                                                | changes the draft; fields left out keep their value                                                |
| `DELETE /posts/{id}`                                               | moves the entry to the trash (204); restorable for 30 days ([trash](./CONTENT-LIFECYCLE.md#trash)) |
| `POST /posts/{id}/publish`                                         | publishes; the optional body is `{ "locales": […], "to": "PUBLISHED" }` (any stage but `DRAFT`)    |
| `POST /posts/{id}/unpublish`                                       | unpublishes; `{ "locales": […], "from": "PUBLISHED" }`                                             |
| `GET`, `PUT`, `DELETE /siteSettings`, `POST /siteSettings/publish` | the same for a singleton; `PUT` creates or changes it                                              |
| `GET /openapi.json`                                                | an OpenAPI 3.1 document of the environment, generated from its schema                              |
| `GET /search?q=…`                                                  | searches the environment's [external search engine](./SEARCH.md#search-proxy), when one is set up  |

Reads take `stage`, `locale` (a comma-separated fallback chain), `select` (comma-separated field apiIds) and `populate` (0–2: how many levels of references and assets to expand into entries and asset objects with a `url`; taxonomy term ids become `{ id, apiId, name, path }`). Writes take `locale` for localized fields. Entries of a hierarchical model carry `hierarchy: { parent, ancestors, path }`. Once a model has [variants](./VARIANTS.md#rest), reads also take `segments` (the matching variant's values in `fields`, plus `variant`) and `variants` (the entries' variants, `*` for all). An entry looks like this:

```json
{
  "data": {
    "id": "j97…",
    "model": "Post",
    "stage": "PUBLISHED",
    "locale": "en",
    "createdAt": "2026-12-06T10:00:00.000Z",
    "updatedAt": "…",
    "publishedAt": "…",
    "localizations": ["en"],
    "documentInStages": ["DRAFT", "PUBLISHED"],
    "fields": { "title": "Hello", "slug": "hello", "author": "j98…" }
  }
}
```

Lists add `"meta": { "first": 25, "skip": 0 }`. Errors are `{ "error": { "code", "message", "details" } }` with the status of their code: 400 `BAD_REQUEST` and `QUERY_TOO_BROAD`, 401 `UNAUTHENTICATED`, 403 `FORBIDDEN`, 404 `NOT_FOUND`, 405 `METHOD_NOT_ALLOWED`, 409 `UNIQUE_VIOLATION` and `SINGLETON_EXISTS`, 422 `VALIDATION_FAILED`, 423 `CONTENT_FROZEN`.

```bash
curl "$CONVEX_SITE_URL/rest/v1/posts?populate=1&where=%7B%22title_starts_with%22%3A%22H%22%7D" \
  -H "Authorization: Bearer $TESSERA_TOKEN"
```

## Filters

`where` (the GraphQL argument, or the REST parameter as JSON) takes keys built from field apiIds, e.g. `title_contains_i`. Keys combine with AND; `AND`, `OR` and `NOT` take lists of nested filters. The GraphQL schema lists a model's keys as `<Model>WhereInput`, the OpenAPI document as `<Model>Where`.

| Keys                                                                                                  | On                                                                                | Match                                                                                  |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `id`, `id_in`                                                                                         | every entry                                                                       | the entry with that id, or one of the ids                                              |
| `createdAt_lt`, `_lte`, `_gt`, `_gte`; the same for `updatedAt` and `publishedAt`                     | every entry                                                                       | a date-time range                                                                      |
| `field`, `field_not`, `field_in`, `field_not_in`                                                      | filterable fields                                                                 | equal, not equal, one of, none of                                                      |
| `field_lt`, `_lte`, `_gt`, `_gte`                                                                     | filterable strings, numbers, dates and date-times                                 | a range                                                                                |
| `field_contains`, `_starts_with`, `_ends_with`, `_not_contains`, `_not_starts_with`, `_not_ends_with` | String, Text, Markdown, Slug, Email and URL fields                                | text, case-sensitive                                                                   |
| `field_contains_i`, `_not_contains_i`, `_starts_with_i`, `_ends_with_i`                               | the same                                                                          | text, ignoring case                                                                    |
| `field_contains`, `_not_contains`, `_contains_i`, `_not_contains_i`                                   | Rich text fields                                                                  | its plain text (what `text` returns), so `"Hello world"` matches across bold and links |
| `field_contains_some`, `_contains_all`, `_contains_none`                                              | lists of text, numbers, booleans, dates, date-times, enumeration values or colors | the list holds one of, all of, or none of the values                                   |
| `field_length`, `_length_gt`, `_length_lt`                                                            | every list field                                                                  | how many items it holds (an empty field holds 0)                                       |
| `field: { … }`                                                                                        | a component field                                                                 | its component matches the nested filter; `field: null` matches an empty field          |
| `field_some`, `_every`, `_none: { … }`                                                                | a list of components (blocks)                                                     | at least one, every (also true for none), or no component matches                      |
| `_search`                                                                                             | models with searchable fields                                                     | full-text search, see below                                                            |
| `field: "web"`, `_not`, `_in`, `_not_in`; `_contains_some`, `_contains_all`, `_contains_none` (lists) | taxonomy fields (terms by apiId or id)                                            | that term exactly, or the listed terms                                                 |
| `field_descendants_of: "tech"`                                                                        | taxonomy fields                                                                   | the term itself or any term below it                                                   |
| `parent: "<entry id>"`, `parent: null`                                                                | hierarchical models                                                               | the entry's children, or the top-level entries                                         |
| `_descendants_of: "<entry id>"`                                                                       | hierarchical models                                                               | every entry below that one (not the entry itself)                                      |
| `path: "/docs/guides"`                                                                                | hierarchical models                                                               | the entry at that path in the stage read                                               |

```graphql
{
  posts(where: { title_contains_i: "launch", tags_contains_some: ["news"], tags_length_lt: 4 }) {
    title
  }
  seo: pages(where: { seo: { metaTitle_starts_with_i: "tessera", noIndex: false } }) {
    title
  }
  heroes: pages(where: { blocks_some: { Hero: { heading_contains_i: "spring" } } }) {
    title
  }
  found: posts(where: { _search: "rocket launch", publishedOn_gte: "2026-01-01" }) {
    title
  }
  prose: posts(where: { content_contains_i: "convex" }) {
    title
  }
}
```

```bash
curl -G "$CONVEX_SITE_URL/rest/v1/pages" -H "Authorization: Bearer $TESSERA_TOKEN" \
  --data-urlencode 'where={"_search":"spring","blocks_some":{"Hero":{"heading_contains_i":"sale"}}}'
```

**Component filters.** A component field that allows one component takes that component's filter (`<Component>WhereInput` in GraphQL, `<Component>Where` in OpenAPI). Every field of the component can be compared, with equality, `_in` and ranges too, whether or not it's marked filterable, and components nest. A field that allows several components (modular blocks) names the ones to match, each with its own filter: `{ Hero: { heading: "Hi" }, Quote: {} }` matches a Hero with that heading or any Quote, and `{}` matches any component (`<Model><Field>ComponentWhereInput` in GraphQL).

**Full-text search.** `_search: "rocket launch"` matches entries whose searchable fields (String, Text, Markdown, Slug and Rich text fields marked **Searchable** in the schema) hold every word, ignoring case and punctuation. Each word must be a whole word, except the last, which may be the start of one (`laun` finds "launch"), as you type. Localized fields are searched in the locales being read. It takes at most 16 words. A role's hidden fields (see [field access](./PERMISSIONS.md)) aren't searched.

- Without `orderBy`, the best matches come first: the search index ranks by how many of the words a field holds, how often, and how short it is. With `orderBy`, that order applies.
- `_search` combines with every other filter: the search finds the candidates and the other filters are checked on them. Only `id`, `id_in` and equality on a unique field narrow a query more; with one of those, `_search` is checked on the entries they name, and results take the default order (`updatedAt_DESC`). Inside `OR` and `NOT`, `_search` is checked on the entries the rest of the filter selects.

**How filters run, and their limits.** One top-level filter that an index answers picks the candidates: `id`/`id_in`, equality on a unique field, `_search`, then equality, `_in`, `_contains_some`, `_contains_all` or a range on a **filterable** field. Every other filter is checked on the candidates once they're loaded. Text, case-insensitive, rich text, length and component filters never use an index, even on filterable fields. Without an index filter, every entry of the model in the stage is a candidate.

- A request that would check more than 1,000 entries fails with `QUERY_TOO_BROAD` (HTTP 400 over REST) instead of answering with part of the result. So does an index filter matching more than 1,000 entries, or a `_search` whose words appear in more than 1,000 (the search index finds entries holding any of the words; fewer, rarer words find fewer). Add an equality, list or range filter on a filterable field, or a `_search`.
- Equality, `_in`, range filters and `orderBy` need a **filterable** field: String, Slug, Email, URL, numbers, booleans, dates, date-times and enumerations can be marked filterable (Schema → field). Taxonomy fields are always filterable.
- Taxonomy and hierarchy filters are indexed equalities, so they pick candidates like equality on a filterable field: `_descendants_of` looks up one index row per tagged term and ancestor (see [how it stays fast](./TAXONOMIES.md#taxonomies-mod-07-ft-17)).
- A role's hidden fields can't be filtered on (`BAD_REQUEST`), and entries the role can't read match nothing.
- Not available yet: filters through references.

**Semantic search.** `_similar: { text: "…" }` (or `_similar: "…"` over REST) finds the entries closest in meaning; `_similar: { id: "…" }` finds entries like that one, which is left out. `threshold` (-1 to 1) drops weaker matches and `limit` (default 50, at most 200) caps how many of the closest the other filters see. Without `orderBy` the closest come first. Entries of searchable models also have `related(first:, models:)` in GraphQL. Both need semantic search set up and turned on (`SEMANTIC_SEARCH_DISABLED`, HTTP 409, otherwise), work at the top level of a filter only, and run over the HTTP endpoints only: live queries answer `SEMANTIC_SEARCH_UNAVAILABLE`. See [SEMANTIC-SEARCH.md](./SEMANTIC-SEARCH.md).

## JavaScript client and live queries

`@tessera/client` sends the same requests over the deployment's Convex connection, and can keep a query live: the callback runs again whenever the content the query read changes.

```ts
import { createClient, richTextToHtml } from "@tessera/client";

const tessera = createClient({ url: "https://happy-otter-123.convex.cloud", token });

const { posts } = await tessera.request<{ posts: { title: string }[] }>(
  "query ($locales: [Locale!]) { posts(first: 5, locales: $locales) { title } }",
  { locales: ["de", "en"] },
);

const subscription = tessera.subscribe("{ posts { title } }", undefined, (data) => render(data));
subscription.unsubscribe();
```

Errors reject (or reach `onError`) as a `TesseraError` with the GraphQL `errors` and a `code`. `richTextToHtml`, `richTextToMarkdown` and `richTextToPlainText` render a rich text field's `json`; the HTML escapes text and keeps only http(s), mailto and relative links. Pass `renderEmbed` to draw embedded entries from `references` (escape what you output with `escapeHtml`).

[`examples/starter`](../examples/starter) is a TanStack Start site built this way.

## Change feed

Every content change of an environment is recorded in order: entries created, their drafts updated, published, unpublished, deleted (moved to the trash), restored and purged, and assets uploaded, changed and deleted. A static build, search indexer or warehouse reads what changed since its last run instead of everything.

```bash
curl "$CONVEX_SITE_URL/rest/v1/changes?limit=100" -H "Authorization: Bearer $TESSERA_TOKEN"
# then, with the cursor it returned:
curl "$CONVEX_SITE_URL/rest/v1/changes?since=$CURSOR" -H "Authorization: Bearer $TESSERA_TOKEN"
```

```json
{
  "data": [
    {
      "cursor": "jx78…300.42",
      "type": "entry",
      "action": "publish",
      "id": "j97e…",
      "model": "Post",
      "stages": ["PUBLISHED"],
      "locales": ["en"],
      "at": "2026-12-08T10:15:00.000Z"
    }
  ],
  "cursor": "jx78…300.42",
  "hasMore": false
}
```

- **Changes, not content.** Each change names the entry (or asset), its model, the stages and locales it touched (`locales: null` means all of them) and when it happened. Read the entries themselves with GraphQL or REST; an entry that's gone answers `null` or 404.
- **Paging.** `limit` is 100 by default and at most 500. Pass the response's `cursor` as `since` next time; without `since`, the feed starts at the oldest change kept. `hasMore` says more changes are waiting already. Store the cursor after you've handled a page, and a crash only repeats work.
- **What a token sees.** Only changes in the stages it reads: a PUBLISHED-only token sees publishes, unpublishes and deletes of published entries, not draft edits. A token following a custom role's [content rules](./PERMISSIONS.md) doesn't see entries the rules hide, judged on the entry's content in that stage (for an unpublish or delete, on what's left: the trashed copy or the draft; for a purge, only rules without conditions). Left-out changes still move the cursor, so a page can come back short, even empty, with `hasMore: true`. Requests without a token can't read the feed.
- **Ordering.** Changes are numbered per environment in the order their writes committed, with no gaps: every change takes the next number from one counter row in the same transaction as the write. Convex runs writes serializably, so two writes that take a number at once conflict and one of them retries; a reader at number N has therefore seen every change before N. The cost is that content writes in one environment serialize on that row, so an environment's write throughput is bounded by how fast single-row commits go (hundreds per second), however many writers there are.
- **Retention.** Changes are kept for 30 days (the `TESSERA_CHANGES_RETENTION_DAYS` deployment variable changes it) and purged hourly. A cursor older than that answers `CURSOR_EXPIRED` (HTTP 410): sync everything again, then read on from the cursor of a request without `since`. A cursor is tied to its environment, so after an alias is promoted to another environment an alias-scoped token's old cursor answers `CURSOR_EXPIRED` too.
- **GraphQL** has the same feed as `changes(since: String, first: Int)`, returning `{ changes { cursor type action id model stages locales at } cursor hasMore }` (tokens and the playground; not public requests). As a live query it updates when changes arrive.
- **JavaScript:** `@tessera/client` reads it as an async iterator.

```ts
for await (const change of tessera.changes({ since: savedCursor })) {
  await reindex(change);
  savedCursor = change.cursor;
}
// Keep listening: tessera.changes({ since, follow: true, pollIntervalMs: 5000, signal })
```

A change to one of an entry's [variants](./VARIANTS.md#caching-and-the-change-feed) is a change of the entry with `variant` set to the variant's id (also in GraphQL's `ContentChange.variant`); other changes don't have the key.

Schema changes aren't in the feed, and neither is content that a schema change deletes (a deleted model or field); copying an environment doesn't fill the copy's feed.

## Persisted queries

Register the queries a frontend sends, and it can send just their id: the SHA-256 of the query's exact text, as 64 lowercase hex characters. URLs stay short and cacheable, and with **lockdown** nothing else runs.

- **Register** them under **Settings → Persisted queries** (_Change settings_), with `tessera queries push ./queries/*.graphql`, or with the management API: `POST /management/v1/persisted-queries` with `{ "queries": [{ "query": "…", "name"?: "…", "hash"?: "…" }], "prune"?: true }` and a token with _Change settings_. A `hash` that doesn't match its query answers `HASH_MISMATCH`; registering a query again only renames it; `prune` deletes the environment's other queries. `GET /management/v1/persisted-queries` lists them.
- **Run** one with `GET /graphql?id=<sha256>&variables=…` (or `id` in a POST body), or Apollo's persisted-query extension: `extensions: { persistedQuery: { version: 1, sha256Hash } }`, as JSON in a GET's `extensions` parameter or in a POST body. An id nobody registered answers `PERSISTED_QUERY_NOT_FOUND` (HTTP 404, message `PersistedQueryNotFound`, which Apollo's link answers by resending the full query). Sent along with a query, the id must be that query's hash, else `PERSISTED_QUERY_HASH_MISMATCH` (400).
- **Lockdown** (a switch per environment, under Settings → Persisted queries) lets API tokens and public requests run only registered queries, queries and mutations alike: sent by id, or as the exact registered text. Anything else answers `PERSISTED_QUERY_REQUIRED` (HTTP 403). The Studio's playground isn't affected, and neither are the REST API, the MCP server and the change feed. Turning it on or off is recorded in the audit log.

```bash
curl "$CONVEX_SITE_URL/graphql?id=42d021f1…397a" -H "Authorization: Bearer $TESSERA_TOKEN"
```

## Schema downloads and llms.txt

For tools and AI agents, each environment describes its own API, as the caller sees it: with a token, its environment and stages (fields its role hides are left out of `llms.txt`); without one, `?project=<slug>&environment=<apiId>` and only the [public](#public-access-without-a-token) models.

- `GET /graphql/schema.graphql`: the GraphQL schema as SDL, the same schema introspection returns.
- `GET /rest/v1/openapi.json`: the REST API's OpenAPI 3.1 document.
- `GET /llms.txt`: a Markdown guide for language models: how to authenticate, the endpoints, stages and locales, every model with its fields and types, an example GraphQL query and REST call per model, enumerations and error codes.

```bash
curl "$CONVEX_SITE_URL/llms.txt" -H "Authorization: Bearer $TESSERA_TOKEN"
curl "$CONVEX_SITE_URL/graphql/schema.graphql?project=demo&environment=main"
```

The playground's **Schema** panel has an **Endpoints** menu that copies these URLs.

## Previews

**Settings → Previews** holds, per model, the URLs where a site shows an entry, e.g. `https://example.com/blog/{slug}?locale={locale}&preview={token}`. A placeholder is the apiId of one of the model's single text, number, date, boolean or enumeration fields, or one of `{id}`, `{locale}`, `{stage}`, `{token}`, `{model}` and `{environment}`. Values are URL-encoded.

`{token}` is a **preview token**: an API token that can read every stage, defaults to `DRAFT` and expires. Use it in place of the site's own token for that visit, and the site's queries return drafts without changes. With the live client, saving a draft in the Studio updates the page at once.

- The entry editor's **Preview** opens the URL in a sheet that slides up from the bottom, sized as a desktop, tablet or phone. At half height the editor above stays usable, so you can edit, save and watch the page change; drag the sheet or press its handle to fill the screen. Its token lasts two hours and is renewed while the preview is open.
- **Share** copies a link with its own token, valid for an hour, a day or a week, for people without a Studio account. Active links are listed under **Settings → Previews**, where their creator or a project admin can revoke them.

Preview tokens don't appear under API tokens. Expired ones are deleted every hour.

## Playground

**API playground** in the Studio runs queries as the signed-in member (every stage is readable), with completion and errors from the live schema, a variables editor, the schema as SDL, and results that update as content changes.

## Errors

Errors follow the GraphQL format, with a code in `extensions.code`: `UNAUTHENTICATED` (missing, unknown, expired or revoked token, including preview tokens; HTTP 401), `FORBIDDEN` (the token can't read that stage, or lacks the permission a mutation needs), `QUERY_TOO_BROAD`, `QUERY_TOO_DEEP` (400), `REQUEST_TOO_LARGE` (413), `RATE_LIMITED` (429, see Limits), `BAD_REQUEST`, the persisted query codes `PERSISTED_QUERY_NOT_FOUND` (404), `PERSISTED_QUERY_HASH_MISMATCH` (400) and `PERSISTED_QUERY_REQUIRED` (403, lockdown), `CURSOR_EXPIRED` (410, the change feed), and the write errors listed under Mutations.
