# GraphQL Content API

Every environment serves its content over GraphQL. The schema is generated from the environment's models and changes as soon as a schema change is applied.

## Endpoint and tokens

- **Endpoint:** `POST {CONVEX_SITE_URL}/graphql` (the Studio shows the full URL under **Settings → API tokens**). `GET` with `query`, `variables` and `operationName` URL parameters works too.
- **Token:** create one under **Settings → API tokens** and send it as `Authorization: Bearer tsr_…`. A token belongs to one environment, reads the stages it's given, and can create, update, delete or publish content when it has those permissions. The secret is shown once; the Studio keeps only its first characters. Revoking a token takes effect immediately. A token can also follow a custom role's [content rules and field access](./PERMISSIONS.md): entries it can't read are left out of results (so a page can come back short), and hidden fields are `null` in GraphQL and absent from REST.
- **CORS:** any origin may call the API; it never uses cookies.

```bash
curl "$CONVEX_SITE_URL/graphql" \
  -H "Authorization: Bearer $TESSERA_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"query":"{ posts(first: 5, orderBy: publishedOn_DESC) { id title slug } }"}'
```

## Public access without a token

Under **Settings → Public API**, someone with _Change settings_ can make models of an environment readable by anyone, each in the stages chosen (usually PUBLISHED only). A request without a token names the project by its slug, and optionally the environment (the primary one otherwise), as URL parameters or headers:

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
- **`orderBy`** takes `createdAt`, `updatedAt`, `publishedAt` or any filterable field, with `_ASC` or `_DESC`. The default is `updatedAt_DESC`.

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

List fields are lists. Fields are nullable, since drafts may lack required values.

**Rich text** is a ProseMirror JSON document (`json`), also rendered as `html`, `markdown` (with GitHub tables) and plain `text`. Documents may hold paragraphs, headings 1–6, bold, italic, underline, strikethrough, inline code, links (to http(s) and mailto addresses, or paths starting with `/`, `#` or `?`), lists, quotes, code blocks, horizontal rules, line breaks and tables; writes with anything else are rejected. A rich text field can allow **embedding entries** of chosen models (Schema → field → Embeddable models): an embed is `{ "type": "embed", "attrs": { "entryId": "…" } }`, and the field's `references` resolves the embedded entries in the stage and locales being read. `html` and `markdown` leave embeds out; render them with `richTextToHtml(json, { renderEmbed })` from `@tessera/client`.

## Assets

Files live in each environment's asset library (**Assets** in the Studio): upload by dropping, pasting or choosing files, or import one from a URL. A file that's already in the library (same SHA-256) isn't stored again; the existing asset is used. Image sizes are read from the file, and the Studio stores a tiny blurred preview (`lqip`) and the dominant color. Alt text and titles are per locale; a **focal point** (click the image in the asset's details) sets where crops center. Asset fields can be limited to file types (`image/*`, `application/pdf`, …), which the API enforces. Assets aren't staged: every stage reads the same library.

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
  assets(kind: IMAGE, first: 10) {
    id
    fileName
    url
  }
  asset(where: { id: "…" }) {
    fileName
    mimeType
    size
  }
}
```

`Asset` has `id`, `fileName`, `mimeType`, `kind` (`IMAGE`, `VIDEO`, `AUDIO`, `DOCUMENT`, `OTHER`), `size` (bytes), `width`, `height`, `alt` and `title` (in the first requested locale that has one), `lqip`, `dominantColor`, `focalPoint`, `createdAt` and `url`.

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
- **`data`** holds field values by apiId. Fields left out keep their value; `null` clears one. Localized fields are written in `locale` (the default locale when left out). Reference and asset fields take ids; rich text, component, location and JSON fields take the same JSON the queries return, with components as `{ "component": "Hero", "data": { … } }`. A slug left empty is filled from its source field.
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

Reads take `stage`, `locale` (a comma-separated fallback chain), `select` (comma-separated field apiIds) and `populate` (0–2: how many levels of references and assets to expand into entries and asset objects with a `url`). Writes take `locale` for localized fields. An entry looks like this:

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

`where` accepts, for every **filterable** field:

- `field`, `field_not`, `field_in`, `field_not_in`
- `field_lt`, `_lte`, `_gt`, `_gte` for numbers, dates and strings
- `field_contains`, `_starts_with`, `_ends_with` and their `_not_` forms for strings
- `field_contains_some`, `_contains_all`, `_contains_none` for list fields

plus `id`, `id_in`, `createdAt_*`/`updatedAt_*`/`publishedAt_*` ranges, and `AND`, `OR`, `NOT` lists of nested filters.

Mark a field **Filterable** in the schema to filter or order by it. One equality, list or range filter on a filterable field is answered from an index; the others are checked on the matching entries. A request that would need to check more than 1,000 entries fails with `QUERY_TOO_BROAD`: add a filter on a filterable field.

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

## Previews

**Settings → Previews** holds, per model, the URLs where a site shows an entry, e.g. `https://example.com/blog/{slug}?locale={locale}&preview={token}`. A placeholder is the apiId of one of the model's single text, number, date, boolean or enumeration fields, or one of `{id}`, `{locale}`, `{stage}`, `{token}`, `{model}` and `{environment}`. Values are URL-encoded.

`{token}` is a **preview token**: an API token that can read every stage, defaults to `DRAFT` and expires. Use it in place of the site's own token for that visit, and the site's queries return drafts without changes. With the live client, saving a draft in the Studio updates the page at once.

- The entry editor's **Preview** opens the URL in a sheet that slides up from the bottom, sized as a desktop, tablet or phone. At half height the editor above stays usable, so you can edit, save and watch the page change; drag the sheet or press its handle to fill the screen. Its token lasts two hours and is renewed while the preview is open.
- **Share** copies a link with its own token, valid for an hour, a day or a week, for people without a Studio account. Active links are listed under **Settings → Previews**, where their creator or a project admin can revoke them.

Preview tokens don't appear under API tokens. Expired ones are deleted every hour.

## Playground

**API playground** in the Studio runs queries as the signed-in member (every stage is readable), with completion and errors from the live schema, a variables editor, the schema as SDL, and results that update as content changes.

## Errors

Errors follow the GraphQL format, with a code in `extensions.code`: `UNAUTHENTICATED` (missing, unknown, expired or revoked token, including preview tokens; HTTP 401), `FORBIDDEN` (the token can't read that stage, or lacks the permission a mutation needs), `QUERY_TOO_BROAD`, `QUERY_TOO_DEEP` (400), `REQUEST_TOO_LARGE` (413), `RATE_LIMITED` (429, see Limits), `BAD_REQUEST`, and the write errors listed under Mutations.
