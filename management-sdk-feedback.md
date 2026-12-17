# @tessera-cms/management feedback

Notes from the first real use of the Management SDK (`management-v0.1.0`): putting a résumé into the `blog` project on `decisive-cardinal-585` from the blog repo (`~/Code/blog`), with a new schema and its content, then reading it from the site. The script is `scripts/tessera-resume.ts` there (`npm run tessera:resume`), with its seed data in `scripts/resume-data.ts`.

What it did, in order: `viewer()`, `schema.get()`, `schema.apply()` (3 `createModel` ops: the `Resume` singleton and the `ResumeRole` and `ResumeSkillGroup` components, schema v1 → v2), `tokens.create()` (a 15-minute token with only content permissions), REST `PUT /rest/v1/resume` and `POST /rest/v1/resume/publish` with that token, `tokens.revoke()`, then a GraphQL read with the site's published-only token. A second run changes nothing.

## What worked

- Every SDK call worked first time against the live deployment: `viewer`, `schema.get`, `schema.apply`, `changesets.list`, `tokens.create` / `list` / `revoke`, `graphql`, `schema.contentSdl`.
- Errors are actionable. A read-only token calling `tokens.list` got `403 FORBIDDEN: This token can't list tokens: give it settings:read or settings:write`; `schema.apply` with an old `baseSchemaVersion` got `409 STALE_CHANGESET: The schema changed since this plan was made: plan again`. Both arrive as `ApiError` with `status` and `code`.
- The changeset shows up in `changesets.list` with `source: "code"` and the title the script gave it.
- Minting a short-lived, narrower token with `tokens.create`, using it, and revoking it in a `finally` is a clean pattern for scripts. The "never stronger than the caller" rule didn't get in the way.
- `tessera typegen` picked up the new models immediately.

## To work through

Roughly by impact.

- [x] **1. No way to write content from the SDK or the client.** The task was "create and manage content with the management SDK", and the SDK can't: [MANAGEMENT-API.md](docs/MANAGEMENT-API.md) says it "changes a project's structure rather than its content", and `ManagementClient` has no entry methods. The content client doesn't fill the gap either: `createHttpClient` sends any document whose URL fits in 6,000 characters as a `GET` (`packages/client/src/http.ts:80` and `:101`), and [CONTENT-API.md](docs/CONTENT-API.md#mutations) says mutations go by `POST` only. Reading that code, a mutation sent through `request()` is refused (not tried; I went straight to REST). The script ends up with a hand-written `fetch` wrapper for `/rest/v1/*`: auth header, JSON body, 404-as-null, error unwrapping.
  - Options: a `content` namespace on `ManagementClient` (or a separate `ContentClient`) with `get`, `list`, `create`, `update`, `upsert` (singletons), `publish`, `unpublish`, `delete` over the REST API, returning typed `ApiError`s like the rest of the SDK; and/or make `HttpClient` send `mutation` documents as `POST`. At minimum, say in both READMEs which package writes content.

- [x] **2. Schema ops are hand-built, and the SDK doesn't export their types.** `schema.apply` takes `SchemaOp[]`, but the package's entry doesn't export `SchemaOp` (nor the model and field shapes inside it), so the script reads them off the method:

  ```ts
  type SchemaOp = Parameters<ManagementClient["schema"]["apply"]>[0]["ops"][number];
  type ModelDef = Extract<SchemaOp, { op: "createModel" }>["model"];
  type FieldDef = ModelDef["fields"][number];
  ```

  There's no `newId` either, so the script copies the `${prefix}_` + 12 × `[a-z0-9]` format from `packages/core/src/ids.ts`. Every field has to spell out `id`, `list`, `required`, `unique`, `localized`, `filterable`, `searchable` and `visibility`; components are wired up by model id (`allowedComponentIds`); and "add only what's missing" is a hand-written loop over `snapshot.models`. The CLI already has the good version of this: `tessera.config.ts`-style models (apiIds, defaults filled in) and `planSchema(current, desired)` in `packages/cli/src/plan.ts`.
  - Export `SchemaOp`, `SchemaSnapshot`, the model/field types and `newId` from `@tessera-cms/management`.
  - Better: expose the config-to-plan path from the SDK, e.g. `tessera.schema.plan(models)` → `{ ops, destructive }` and `tessera.schema.applyConfig(models, { confirmDestructive })`, taking the same model shape `defineConfig` does. Then a script needs neither ids nor flags, and it shares the CLI's matching by id/apiId.

- [ ] **3. The first token has to come from somewhere else.** The SDK starts from a token with `schema:write`, which only the Studio can create. The blog repo got one by signing in with the Studio owner's password (from the macOS Keychain, through `api.auth.signInWithUsernamePassword`) and calling `api.apiTokens.create` over Convex, as `scripts/import-markdown-to-tessera.mjs` already does. That works, but it's an internal API.
  - A documented path for scripts: `tessera login` plus `tessera token create --permissions … --expires 30d`, or a device-code flow that hands back a token. Or at least a section in [INSTALLING.md](docs/INSTALLING.md) / the SDK README: "create a token in the Studio with these permissions", with the exact checkbox labels.

- [x] **4. Typegen makes required fields nullable.** `Resume.name` and `ResumeRole.startDate` are `required: true` but generate as `string | null`, so the site maps every field through `?? ''` / `?? []` before rendering. Post titles behave the same. This follows the SDL, and [CONTENT-API.md](docs/CONTENT-API.md) says why: "Fields are nullable, since drafts may lack required values." That's right for draft reads, but a site reading with a `PUBLISHED`-only token only ever sees entries that passed validation.
  - A typegen setting, e.g. `typegen: { stage: "PUBLISHED" }`, that emits required fields (and required list items) as non-null. Or emit them non-null whenever the token generating the types reads only `PUBLISHED`.

- [x] **5. Writing the same content again isn't a no-op.** Two things showed up on the second run, before the script learned to compare first:
  - `POST /rest/v1/resume/publish` with unchanged content made a new published revision (revision 2, identical to revision 1).
  - `PUT` with component items that carry no `id` gives every item a new `cmp_…` id, so items lose their identity (and any translations attached to it) on every sync.
    The script now `GET`s the draft, strips `id`s, compares with sorted keys, and skips the write when nothing changed. Suggestions: let publish skip (or report `unchanged: true`) when the draft equals the latest published version; and either match id-less component items to existing ones by position, or say plainly in the REST docs that writing without ids replaces the items, and show the read-modify-write pattern.

- [x] **6. Node engines skip 23.** `management`, `client` (and likely the other packages) declare `"node": "^22.12.0 || ^24.0.0 || >=26.0.0"`, so `npm install` on Node 23.6 prints `EBADENGINE`. Everything worked on 23.6, including running the script as TypeScript (`node scripts/tessera-resume.ts` with type stripping). Consider `>=22.12.0`, or say why odd versions are excluded.

- [x] **7. REST write body shape isn't stated.** The REST table in [CONTENT-API.md](docs/CONTENT-API.md#rest-api) says `POST` "creates a draft from the body's fields" and singleton `PUT` "creates or changes it", and the example response wraps values in `"fields"`. It isn't said whether the request body is the fields themselves or `{ "fields": … }` (it's the fields themselves), or whether `PUT` on a singleton replaces the whole entry or keeps fields left out as `PATCH` does. A request example next to the response example would answer both.

- [x] **8. Small things.**
  - `npm i -D github:iamjohnlong/tessera-cms#management-v0.1.0` worked as-is with npm; the README only shows pnpm and bun.
  - The README's token example creates and revokes, but not in a `try`/`finally`; showing that (with an `expiresAt` as a backstop) would steer scripts toward not leaking tokens when a step fails.
  - `ApiError.details` on a refused `schema.apply` would help in logs; the script prints it, but its shape per code isn't documented.
