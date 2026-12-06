# GraphQL Content API

Every environment serves its content over GraphQL. The schema is generated from the environment's models and changes as soon as a schema change is applied.

## Endpoint and tokens

- **Endpoint:** `POST {CONVEX_SITE_URL}/graphql` (the Studio shows the full URL under **Settings → API tokens**). `GET` with `query`, `variables` and `operationName` URL parameters works too.
- **Token:** create one under **Settings → API tokens** and send it as `Authorization: Bearer tsr_…`. A token belongs to one environment and reads either published content, or published and draft content (for previews). The secret is shown once; the Studio keeps only its first characters. Revoking a token takes effect immediately.
- **CORS:** any origin may call the API; it never uses cookies.

```bash
curl "$CONVEX_SITE_URL/graphql" \
  -H "Authorization: Bearer $TESSERA_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"query":"{ posts(first: 5, orderBy: publishedOn_DESC) { id title slug } }"}'
```

## Queries

For a model `Post` (plural `Posts`):

| Field                                                | Returns                                            |
| ---------------------------------------------------- | -------------------------------------------------- |
| `post(where: PostWhereUniqueInput!, stage, locales)` | One entry by `id` or by a unique field, or `null`. |
| `posts(where, orderBy, first, skip, stage, locales)` | A page of entries.                                 |

A singleton `Settings` gets one field, `settings(stage, locales)`.

- **`stage`** defaults to `PUBLISHED`. The token must be allowed to read the stage.
- **`locales`** is the fallback chain, e.g. `locales: [de, en]`; a localized field takes its value from the first locale that has one. It defaults to the environment's default locale and its fallbacks. Locale codes with `-` are written with `_` (`pt_BR`).
- **`first`** defaults to 25 and is capped at 100; `skip + first` can't exceed 1,000.
- **`orderBy`** takes `createdAt`, `updatedAt`, `publishedAt` or any filterable field, with `_ASC` or `_DESC`. The default is `updatedAt_DESC`.

Every entry has `id`, `createdAt`, `updatedAt`, `publishedAt`, `stage`, `locale`, `localizations` and `documentInStages`, plus its fields:

| Field type                                      | GraphQL type                                                               |
| ----------------------------------------------- | -------------------------------------------------------------------------- |
| String, Text, Markdown, Slug, Email, URL, Color | `String`                                                                   |
| Integer, Float, Boolean                         | `Int`, `Float`, `Boolean`                                                  |
| Date, Date & time                               | `Date` (`YYYY-MM-DD`), `DateTime` (ISO 8601, UTC)                          |
| JSON                                            | `Json`                                                                     |
| Location                                        | `Location { latitude longitude }`                                          |
| Rich text                                       | `RichText { json text }`                                                   |
| Enumeration                                     | the enumeration's enum type                                                |
| Reference, Component                            | the target type, or a union `<Model><Field>Union` when several are allowed |

List fields are lists. Fields are nullable, since drafts may lack required values.

## Filters

`where` accepts, for every **filterable** field:

- `field`, `field_not`, `field_in`, `field_not_in`
- `field_lt`, `_lte`, `_gt`, `_gte` for numbers, dates and strings
- `field_contains`, `_starts_with`, `_ends_with` and their `_not_` forms for strings
- `field_contains_some`, `_contains_all`, `_contains_none` for list fields

plus `id`, `id_in`, `createdAt_*`/`updatedAt_*`/`publishedAt_*` ranges, and `AND`, `OR`, `NOT` lists of nested filters.

Mark a field **Filterable** in the schema to filter or order by it. One equality, list or range filter on a filterable field is answered from an index; the others are checked on the matching entries. A request that would need to check more than 1,000 entries fails with `QUERY_TOO_BROAD`: add a filter on a filterable field.

## Errors

Errors follow the GraphQL format, with a code in `extensions.code`: `UNAUTHENTICATED` (missing, unknown, expired or revoked token; HTTP 401), `FORBIDDEN` (the token can't read that stage), `QUERY_TOO_BROAD`, `BAD_REQUEST`.
