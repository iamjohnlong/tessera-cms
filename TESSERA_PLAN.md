# Tessera — open-source Hygraph alternative: feature catalog, architecture, roadmap + Phase 0 scaffold

## Context
The user wants an open-source, MIT-licensed alternative to Hygraph, with full feature parity plus better and new features, built on Convex. Research covered Hygraph, Sanity, Contentful, Payload, Strapi, Directus, Storyblok, Prismic, DatoCMS, Contentstack, Kontent.ai, Builder.io, TinaCMS, Keystone, Webiny, Ghost, Decap, Agility, Statamic/Craft, Cloudflare EmDash and the latest Convex platform; it was done on 2026-12-05. Executing this plan produces two things in the empty repo `/Users/johnlong/Code/cms`:
1. Docs: feature catalog, architecture, roadmap and competitive research (content is given verbatim below).
2. A pnpm + Turborepo monorepo with TanStack Start for Solid and ui-sdk (Studio app) and Convex (backend), implementing the core data model end to end. That covers projects, environments, locales, a changeset-based schema engine, entries with draft/publish/versions, field indexing, and a minimal Studio that exercises all of it.

## Fixed decisions (user-chosen or settled by research)
- **Name:** Tessera. Package scope `@tessera-cms/*`. License MIT, with "Copyright (c) 2026 Tessera contributors". Every feature is free; there is no enterprise gating.
- **Stack (user override of the React default, 2026-12-05):** TanStack Start for **SolidJS**: Router, Query, Form, Table; Solid 2, TypeScript strict, Tailwind v4. UI components come from **ui-sdk** (`@ui-sdk/solid`, https://ui-sdk.dev), not shadcn/ui. Convex is the backend; Zod handles forms and search params. Use the latest versions, including pre-releases.
  - `@ui-sdk/solid` (0.1.0-beta.24, Apache-2.0) requires `solid-js ^2` and `@solidjs/web ^2`. That puts the whole Studio on the Solid 2 line. TanStack develops it on the `solid-router-v2-pre` branch, which publishes the `rc` tags:
    - `@tanstack/solid-start` and `@tanstack/solid-router`: `2.0.0-rc.12`;
    - `@tanstack/solid-query`: `6.0.0-rc.6`;
    - `@tanstack/solid-router-ssr-query`: `2.0.0-rc.9`;
    - the Vite plugin: **`@solidjs/vite-plugin` 3.0.1**, which replaces `vite-plugin-solid` (2.x supports Solid 1 only).
  - **TanStack Form and Table have no Solid 2 adapter yet** (checked 2026-12-05):
    - Both `@tanstack/solid-form` lines (1.33.6 and 2.0.0-alpha.3) are built against Solid 1.
    - `@tanstack/solid-table` 9.x is capped at Solid 1 (TanStack/table#6643), and the Solid 2 version (v10) is still an open PR (#6648).
    - **Form:** the Studio uses `@tanstack/form-core` (framework-agnostic) through a thin Solid 2 adapter in `apps/studio/src/lib/form.ts`, swapped for the official adapter once it ships.
    - **Table:** P0 renders the entries table with `<For>` and `@tessera-cms/ui` table styles, and adopts `@tanstack/solid-table` v10 when it's released.
  - There are no official Convex Solid bindings. `@convex-dev/react-query` and `@convex-dev/auth/react` are React-only, and `convex-solidjs` (0.0.3) targets Solid 1 and hasn't been updated since Aug 2025. Tessera therefore ships its own small `@tessera-cms/convex-solid` package (Step 4a).
- **Monorepo:** pnpm workspaces with a pnpm **catalog** in `pnpm-workspace.yaml`, so every package uses one version of `solid-js`, `convex`, TanStack, ui-sdk, TypeScript, Vitest and Zod. **Turborepo** runs the task graph (`dev`, `build`, `typecheck`, `test`, `codegen`) with caching. Biome runs from the root.
- **Auth:** Convex Auth (`@convex-dev/auth`, 2.x) with the **username + password** method in Phase 0 (updated in C6). In 2.x every method is a Convex component; email + password needs Resend and email verification, so it comes later along with OAuth and passkeys.
  - The Solid client is built on the framework-agnostic `@convex-dev/auth/browser` export (`AuthClient`, `TokenStorage`, `runWithMutex`) in `@tessera-cms/convex-solid`.
  - Convex Auth has no TanStack Start SSR integration, so every Studio route that needs auth sets `ssr: false`. The Studio is app-like.
  - The only code that reads identity is `packages/backend/convex/lib/auth.ts`.
- **AI runtime (Phase 1+):** the Convex Agent component (`@convex-dev/agent`, AI SDK v7). Users bring their own provider key.
- **Tenancy:** self-hosted. One install is one Convex deployment, which is one organization with many projects. Every row is scoped by `projectId`/`environmentId`. Cloud SaaS comes later and uses the same schema: a control-plane deployment plus dedicated deployments for big tenants.
- **Schema definition:** there are three authoring surfaces, all producing the same artifact, a **schema changeset**: an ordered list of `SchemaOp`. The visual builder (UI), schema-as-code (`tessera.config.ts` plus the CLI) and the Model Copilot agent all create changesets. A human reviews and applies them, and applying is refused when the changeset is stale.
- **Public API:** GraphQL-first (Hygraph parity), plus REST, plus a live SDK over Convex WebSockets. These ship in Phase 1/2, not Phase 0.
- **Convex storage design: one fixed generic schema, no per-project codegen.**
  - Indexes can only be created at deploy time, with 32 per table.
  - Documents are limited to 1 MiB.
  - Field values are keyed by stable field IDs.
  - A denormalized `fieldIndex` table gives filtering and sorting on any user-defined field.

## Approach
Steps are ordered so the tree builds and tests pass after each one. Steps 1 → 2 → 3 → 4a → 4b → 4c are sequential. Step 5 (docs) is independent and can be done at any point.

### Build chunks (execution order)
The steps below are built in 13 small chunks. Each chunk ends green before the next one starts: its own checks pass and it is committed separately. If a chunk fails its check, fix it inside that chunk; never carry a red chunk forward.

| # | Chunk | Covers | Done when |
|---|---|---|---|
| C1 | Monorepo skeleton | Step 1: root `package.json`, `pnpm-workspace.yaml` (catalog), `turbo.json`, `tsconfig.base.json`, `biome.json`, `.gitignore`, `LICENSE`, `README.md`, `AGENTS.md`, `git init` | `pnpm install` and `pnpm lint` pass; `pnpm typecheck` runs (no packages yet) |
| C2 | Docs | Step 5: `docs/*.md` + `docs/research/*` | files written; `pnpm lint` passes |
| C3 | Core: schema + changesets | Step 2 files 1–5 (`ids`, `fieldTypes`, `schemaTypes`, `ops`, `applyOps`) + `applyOps.test.ts` | `@tessera-cms/core` typecheck + test green |
| C4 | Core: diff | Step 2 file 6 (`diff`) + `diff.test.ts` | core typecheck + test green |
| C5 | Core: entries | Step 2 files 7–10 (`entryData`, `validateEntry`, `indexing`, `index`) + `validateEntry.test.ts` | core typecheck + test green |
| C6 | Backend: foundation | Step 3 package setup, local Convex deployment + codegen, Convex Auth, `schema.ts`, `lib/errors`, `lib/auth`, `lib/access`, `instance.ts`, `projects.ts`, `environments.ts` + `projects.test.ts` | backend codegen, typecheck + test green |
| C7 | Backend: schema engine | `lib/snapshot`, `models.ts`, `changesets.ts`, `maintenance.ts` + `changesets.test.ts` | backend typecheck + test green |
| C8 | Backend: content | `lib/entryStore`, `entries.ts` + `entries.test.ts` | backend typecheck + test green |
| C9 | Convex ↔ Solid bindings | Step 4a: `@tessera-cms/convex-solid` + `queryClient.test.ts` | package typecheck + test green |
| C10 | UI kit | Step 4b: `@tessera-cms/ui` wrappers + `styles.css`, ui-sdk skill | package typecheck green |
| C11 | Studio: shell + auth + projects | Step 4c scaffold, `vite.config.ts`, `router.tsx`, `form.ts`, `__root`, `sign-in`, `_authed` guard, projects list + create dialog | typecheck green; in the browser: sign up and create project "Demo" |
| C12 | Studio: schema builder | `$slug` layout + `schema.tsx` (add model, add field, delete field) | typecheck green; in the browser: add model `Post` with its 3 fields |
| C13 | Studio: content | entries list + entry editor (create, save, publish, unpublish, delete, versions) | full Verification: `pnpm typecheck`, `pnpm lint`, `pnpm test`, the complete manual end-to-end, and a screenshot |

### Step 1 — Monorepo and tooling (pnpm workspaces + catalog + Turborepo)
Create these files at the repo root:
- `package.json`:
  - `"private": true`, `"packageManager": "pnpm@12.27.0"`, `"engines": {"node": ">=22"}`.
  - Scripts:
    - `"dev": "turbo run dev"`
    - `"build": "turbo run build"`
    - `"typecheck": "turbo run typecheck"`
    - `"test": "turbo run test"`
    - `"codegen": "turbo run codegen"`
    - `"lint": "biome check ."`
  - devDependencies: `turbo`, `typescript`, `@biomejs/biome`, `vitest`, all as `catalog:`.
- `pnpm-workspace.yaml`:
  - `packages: ["apps/*", "packages/*"]`.
  - `catalog:` pins these exact versions, each checked against its release page on 2026-12-05:
    | Area | Package → version |
    |---|---|
    | Tooling | `turbo` 2.11.13 · `@biomejs/biome` 2.6.10 · `vitest` 5.2.0-beta.1 · `@typescript/native` → `npm:typescript@7.1.1-rc` · `typescript` → `npm:@typescript/typescript6@6.0.2` |
    | Convex | `convex` 1.51.1 · `convex-helpers` 0.1.138 · `convex-test` 0.0.76 · `@convex-dev/auth` 2.1.0 · `@edge-runtime/vm` 5.0.0 |
    | Solid | `solid-js` 2.0.4 · `@solidjs/web` 2.0.4 · `@solidjs/vite-plugin` 3.0.1 · `vite` 8.4.1 |
    | TanStack | `@tanstack/solid-start` 2.0.0-rc.12 · `@tanstack/solid-router` 2.0.0-rc.12 · `@tanstack/solid-query` 6.0.0-rc.6 · `@tanstack/solid-router-ssr-query` 2.0.0-rc.9 · `@tanstack/form-core` 1.33.6 (2.0.0-alpha.3 skipped: undocumented API) |
    | UI | `@ui-sdk/solid` 0.1.0-beta.24 · `@ui-sdk/core` 0.1.0-beta.24 · `tailwindcss` 4.3.5 · `@tailwindcss/vite` 4.3.5 |
    | Validation | `zod` 4.6.7 |
    | Phase 1 (not installed in P0) | `@convex-dev/agent` 0.7.12-beta.0 · `ai` 7.1.1 · `@auth/core` 0.41.3 (OAuth providers) |
  - The rule: take the newest of stable, `rc`, `beta` and `alpha`. `canary`, `nightly` and `dev` tags are skipped (e.g. `turbo` canary, `typescript` `7.2.0-dev`).
  - **TypeScript** follows TanStack's own Solid 2 examples:
    - `typescript` is aliased to `@typescript/typescript6`, for tools that need the JS compiler API, which TS 7 (native) doesn't ship.
    - TS 7 is installed as `@typescript/native`, and `typecheck` scripts run it.
    - Check which `tsc` binary each script resolves to at install.
  - pnpm 12 defaults `minimumReleaseAge` to 1440 minutes (1 day). A version younger than that (e.g. `typescript@7.1.1-rc`, published 2026-12-04) can be rejected; if so, see the contingency.
  - Every package depends on them with `"catalog:"`, which keeps Solid 1 out of the tree.
- `turbo.json`:
  - `dev`: `persistent`, `cache: false`.
  - `build`: `dependsOn: ["^build"]`, `outputs: ["dist/**", ".output/**"]`.
  - `typecheck`: no outputs.
  - `test`: no outputs.
  - `codegen`: `cache: false`. Only `@tessera-cms/backend` defines it, and `convex/_generated` is committed, so typecheck doesn't depend on it.
- `tsconfig.base.json`: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes: false`, `target: ES2023`, `module: ESNext`, `moduleResolution: Bundler`, `skipLibCheck`, `isolatedModules`. The Solid packages (`ui`, `convex-solid`, `studio`) add `"jsx": "preserve"` and `"jsxImportSource": "@solidjs/web"` in their own tsconfig. In Solid 2 the renderer package owns the JSX types.
- `biome.json`: recommended rules plus the Solid domain (`"domains": {"solid": "recommended"}`); React-only rules stay off. Ignore `**/_generated/**`, `**/routeTree.gen.ts` and `.turbo`.
- `.gitignore`: `node_modules`, `.env.local`, `.convex/`, `dist`, `.output`, `.tanstack`, `.vinxi`, `.turbo`.
- `AGENTS.md`: the ui-sdk note from its quick start. Before using ui-sdk, follow the ui-sdk skill if it's installed and read `node_modules/@ui-sdk/solid/docs/llms.txt`. To build a new component, also search `node_modules/@ui-sdk/solid/docs/core.md` by heading and read `rendering.md` next to it.
- `LICENSE`: the MIT text. Note in the README that `@ui-sdk/*` is Apache-2.0, which is compatible.
- `README.md`: what Tessera is (1 paragraph), the repo layout, prerequisites (Node ≥22, pnpm), `pnpm install`, `pnpm dev`, and links to `docs/*`.
- `git init` if the repo isn't a git repo yet.

### Step 2 — `packages/core` (`@tessera-cms/core`): schema model, changeset engine, entry validation
- **Package setup:**
  - Pure TypeScript with no runtime dependencies other than `convex`, which supplies `convex/values`.
  - `package.json` has `"type": "module"` and `exports: {".": "./src/index.ts"}`. It is consumed as source: Convex's esbuild bundles workspace packages, and Vite handles TS source.
  - Scripts: `typecheck: tsc --noEmit`, `test: vitest run`.
  - Tests run in a node environment.
- **Validators are the single source of truth.** Define every schema shape with `v.*` from `convex/values` and derive TS types with `Infer<typeof …>`. The backend uses the same validators for table columns and function args. Do **not** also define Zod versions of these shapes.

Files (all under `packages/core/src/`):
1. **`ids.ts`**
   - `newId(prefix: "mdl" | "fld" | "enm" | "val"): string` returns `${prefix}_` plus 12 chars from `[a-z0-9]`, using `crypto.getRandomValues`.
   - `API_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/`.
   - `RESERVED_FIELD_API_IDS = ["id","createdAt","updatedAt","publishedAt","createdBy","updatedBy","publishedBy","stage","locale","localizations","documentInStages","history","versions","scheduledIn","status","__typename"]`.
   - `RESERVED_MODEL_API_IDS = ["Query","Mutation","Subscription","Asset","User","Node","Locale","Stage"]`.
2. **`fieldTypes.ts`**
   - `FIELD_TYPES = ["string","text","markdown","slug","richText","int","float","boolean","date","datetime","json","color","location","enum","reference","component","email","url"] as const`.
   - Asset, taxonomy and remote fields arrive in Phase 1/2, together with their tables.
   - `INDEXABLE_TYPES = ["string","slug","email","url","int","float","boolean","date","datetime","enum"]`.
   - `UNIQUE_CAPABLE_TYPES = ["string","slug","email","url","int","float","date","datetime"]`.
   - `SEARCHABLE_TYPES = ["string","text","markdown","slug","richText"]`.
   - `NON_LOCALIZABLE_TYPES = ["reference","component"]`.
3. **`schemaTypes.ts`**: these validators and their `Infer` types.
   - `validationsV = v.object({ minLength?, maxLength?, min?, max?, minItems?, maxItems?, pattern?: v.object({ regex: v.string(), flags: v.optional(v.string()), message: v.optional(v.string()) }) })`. All numeric fields are `v.optional(v.number())`.
   - `fieldConfigV = v.object({ allowedModelIds?: string[], allowedComponentIds?: string[], enumerationId?: string, slugSourceFieldId?: string })`. All properties are optional.
   - `fieldDefV = v.object({ id, apiId, displayName, description?, type: union of FIELD_TYPES literals, list: boolean, required: boolean, unique: boolean, localized: boolean, visibility: "readWrite"|"readOnly"|"hidden"|"apiOnly", filterable: boolean, searchable: boolean, initialValue?: v.any(), validations?: validationsV, config?: fieldConfigV })`.
   - `modelDefV = v.object({ id, apiId, pluralApiId, displayName, description?, kind: "model"|"singleton"|"component", fields: v.array(fieldDefV), titleFieldId? })`.
   - `enumerationDefV = v.object({ id, apiId, displayName, values: v.array(v.object({ id, apiId, displayName })) })`.
   - `schemaSnapshotV = v.object({ models: v.array(modelDefV), enumerations: v.array(enumerationDefV) })`.
4. **`ops.ts`**: `schemaOpV`, a `v.union` discriminated by `op`. Exact members:
   - `{op:"createModel", model}`
   - `{op:"updateModel", modelId, patch:{apiId?, pluralApiId?, displayName?, description?, titleFieldId?}}`
   - `{op:"deleteModel", modelId}`
   - `{op:"addField", modelId, field, position?: number}`
   - `{op:"updateField", modelId, fieldId, patch: every fieldDefV property except id and type, all optional}`. Changing a field's type is not an op: delete the field and add a new one (the same rule as Hygraph).
   - `{op:"deleteField", modelId, fieldId}`
   - `{op:"reorderFields", modelId, fieldIds: string[]}`
   - `{op:"createEnumeration", enumeration}`
   - `{op:"updateEnumeration", enumerationId, patch:{apiId?, displayName?, values?}}`
   - `{op:"deleteEnumeration", enumerationId}`
5. **`applyOps.ts`**
   - `applyOps(snapshot, ops): SchemaSnapshot` is pure. It returns a new snapshot or throws `SchemaError` (`class SchemaError extends Error { issues: {opIndex:number; path:string; message:string}[] }`), collecting every issue it can.
   - Invariants checked after all ops are applied:
     - Every apiId matches `API_ID_PATTERN`.
     - Model `apiId` and `pluralApiId` are unique across all models and enumerations, and are not in `RESERVED_MODEL_API_IDS`.
     - Field apiIds are unique within a model and not in `RESERVED_FIELD_API_IDS`.
     - Field ids are unique within a model.
     - A model has at most 500 fields and at most 64 fields with `filterable: true`.
     - `filterable` is allowed only on `INDEXABLE_TYPES`.
     - `unique` is allowed only on `UNIQUE_CAPABLE_TYPES`, requires `list:false`, and forces `filterable:true`. Reject unique without filterable as an issue; don't auto-fix it.
     - `searchable` is allowed only on `SEARCHABLE_TYPES`.
     - `localized` is not allowed on `NON_LOCALIZABLE_TYPES`.
     - `titleFieldId` must point to a `string` field of the same model, with `list:false`.
     - `reference` requires a non-empty `allowedModelIds`, all of kind `model`/`singleton`.
     - `component` requires a non-empty `allowedComponentIds`, all of kind `component`.
     - A component may not contain itself, directly or transitively.
     - `enum` requires `enumerationId` to exist.
     - `slugSourceFieldId` must point to a string field in the same model.
     - Deleting a model or enumeration that other fields still reference is an issue.
     - `reorderFields` must list exactly the model's current field ids.
   - `isDestructiveOp(op, before: SchemaSnapshot): boolean` is true for:
     - `deleteModel`, `deleteField`, `deleteEnumeration`;
     - `updateEnumeration` that removes a value id;
     - `updateField` that changes `localized`, or turns `list` from true to false.
6. **`diff.ts`**: `diffSchemas(from, to): SchemaOp[]`.
   - Models are matched by `id` and fields by `id`.
   - Op order: createEnumeration → updateEnumeration → createModel (fields included; create models whose fields reference not-yet-created models as field-less first, then `addField`) → updateModel → addField → updateField → reorderFields (only when the order differs) → deleteField → deleteModel → deleteEnumeration.
   - Invariant: `applyOps(a, diffSchemas(a, b))` deep-equals `b` (field order included) for any valid `a`, `b`.
7. **`entryData.ts`**
   - Stored entry data is `Record<fieldId, unknown>`; API/Studio data is `Record<apiId, unknown>`.
   - `toStored(model, snapshot, apiData)` and `toApi(model, snapshot, storedData)` convert keys, recursing into component values.
   - An unknown apiId produces a validation error with code `unknownField`.
   - Value shapes:
     - Reference: one entry id `string | null`, or `string[]` when `list`.
     - Component: `{ component: "<componentModelId>", data: Record<fieldId, unknown> }`, or an array of these when `list`. Nested Convex keys may not start with `_`, so keys never use `_`.
     - Rich text: a ProseMirror JSON document, `{type:"doc", content:[...]}`.
     - Location: `{lat:number(-90..90), lng:number(-180..180)}`.
     - Color: `/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/`.
     - Date: `YYYY-MM-DD`.
     - Datetime: an ISO-8601 string ending in `Z` that `Date.parse` accepts.
     - Slug: `/^[a-z0-9]+(?:-[a-z0-9]+)*$/`.
     - Email: `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`.
     - URL: anything `new URL()` accepts, with an `http`/`https` scheme.
     - Enum: an enumeration value `apiId`.
     - JSON: any value.
   - `splitByLocalization(model, storedData)` returns `{neutral, localized}`.
8. **`validateEntry.ts`**
   - `validateEntryData(model, snapshot, apiData, {mode: "draft"|"publish"})` returns `{ok:true} | {ok:false; errors: {path:string; code:string; message:string}[]}`. `path` is the apiId path, e.g. `blocks[2].title`.
   - Draft mode checks types and validations only for fields that are present.
   - Publish mode also checks `required`: a field is missing when it is absent, `null`, `""`, or an empty array.
   - Error codes: `required`, `type`, `minLength`, `maxLength`, `pattern`, `min`, `max`, `minItems`, `maxItems`, `enumValue`, `unknownField`, `componentType`.
   - Unique fields reject strings longer than 1024 chars (`maxLength`).
9. **`indexing.ts`**
   - `indexValues(field, storedValue): (string|number|boolean|null)[]` covers filterable fields only. List values give one entry per element. Strings over 1024 chars are not indexed and give an empty result. Date and datetime values are indexed as their ISO strings, which sort lexicographically. An absent value gives `[null]`, so `field: null` filters work.
   - `buildSearchText(model, storedData): string` joins the searchable fields with `\n`. Rich text contributes its text nodes. The result is capped at 32,768 chars.
10. **`index.ts`** re-exports everything above.

Tests: `src/applyOps.test.ts`, `src/diff.test.ts` and `src/validateEntry.test.ts`, with the cases listed under Verification.

### Step 3 — `packages/backend` (`@tessera-cms/backend`): Convex schema and functions
- **Package setup:**
  - Holds `package.json`, `convex/`, `vitest.config.ts` and `tsconfig.json`. No `convex.json` is needed, because the default `convex/` directory is used.
  - Scripts:
    - `dev: convex dev`
    - `codegen: convex codegen`
    - `typecheck: tsc --noEmit -p convex`
    - `test: vitest run`
  - Dependencies: `convex`, `convex-helpers`, `@convex-dev/auth` (plus its required `@auth/core` version), `@tessera-cms/core: workspace:*`.
  - devDependencies: `convex-test`, `vitest`, `@edge-runtime/vm`.
  - The vitest config uses `environment: "edge-runtime"` and `server.deps.inline: ["convex-test"]`.
  - Commit `convex/_generated`.
- **Auth setup (Convex Auth 2.x, as built in C6):**
  - `convex/convex.config.ts` mounts the `auth`, `authPassword` and `authUsername` components.
  - `convex/auth.config.ts` lists `convexAuthProvider()`. The deployment signs its own tokens, so there are no JWT secrets to configure.
  - `convex/auth.ts` exports `signOut`, `refreshSession` and `isAuthenticated`, plus `signUpWithUsernamePassword`, `signInWithUsernamePassword` and `changePassword` from `setupUsernamePassword(...).attachUserCallbacks({ createUser: internal.users.createUser })`.
  - `schema.ts` gains an empty `users` table.

**`convex/schema.ts`** tables (every `userId` is `v.string()`, which keeps us agnostic to where Convex Auth stores users):
- **`instanceMembers`** `{userId, role: "owner"|"admin"|"member"}`. Index `by_user [userId]`.
- **`projects`** `{slug, name, description?, createdBy}`. Index `by_slug [slug]`.
- **`roles`** `{projectId, key, name, system: boolean, permissions: v.array(v.string())}`. Index `by_project_key [projectId, key]`.
- **`projectMembers`** `{projectId, userId, roleId}`. Indexes `by_project_user [projectId, userId]` and `by_user [userId]`.
- **`environments`** `{projectId, apiId, displayName, isPrimary, schemaVersion: number, defaultLocale: string, locales: v.array(v.object({code, displayName, fallbacks: v.array(v.string())})), stages: v.array(v.object({apiId, displayName, color, system: boolean}))}`. Index `by_project_apiId [projectId, apiId]`.
- **`models`** `{projectId, environmentId, ...modelDefV fields}`. The stable model id is stored as `modelId`, renamed from `modelDefV.id`. Indexes `by_env_modelId [environmentId, modelId]` and `by_env_apiId [environmentId, apiId]`.
- **`enumerations`** `{projectId, environmentId, enumId, apiId, displayName, values}`. Indexes `by_env_enumId` and `by_env_apiId`.
- **`schemaChangesets`** `{projectId, environmentId, title, source: "ui"|"code"|"agent", status: "draft"|"applied"|"discarded", ops: v.array(schemaOpV), baseSchemaVersion: number, destructive: boolean, createdBy, appliedBy?, appliedAt?}`. Index `by_env_status [environmentId, status]`.
- **`entries`** `{projectId, environmentId, modelId, createdBy, updatedBy, updatedAt: number, revision: number, firstPublishedAt?}`. Index `by_env_model [environmentId, modelId]`.
- **`entryDocuments`** `{projectId, environmentId, modelId, entryId: v.id("entries"), stage, locale, data: v.record(v.string(), v.any()), searchText, updatedAt, updatedBy, publishedAt?}`.
  - `locale` is a locale code, or the literal `"*"` for the locale-neutral document that holds the non-localized fields.
  - An entry exists in a stage exactly when its `"*"` document exists in that stage.
  - Indexes: `by_entry_stage_locale [entryId, stage, locale]`, `by_list [environmentId, modelId, stage, locale, updatedAt]` and `by_env_locale [environmentId, locale]`.
  - Search index `search_text {searchField: "searchText", filterFields: ["environmentId","modelId","stage","locale"]}`.
- **`entryVersions`** `{projectId, environmentId, entryId, revision, stage, locale, data, createdBy}`. One row per (publish, document). Index `by_entry_revision [entryId, revision]`.
- **`fieldIndex`** `{environmentId, modelId, stage, locale, fieldId, value: v.union(v.string(), v.number(), v.boolean(), v.null()), entryId: v.id("entries")}`. Indexes `by_value [environmentId, modelId, stage, locale, fieldId, value]` and `by_entry [entryId, stage, locale]`.
- **`entryReferences`** `{environmentId, stage, locale, fromEntryId, fromModelId, fieldId, toEntryId, position}`. Indexes `by_from [fromEntryId, stage, locale]` and `by_to [toEntryId, stage]`.
- **`auditLog`** `{projectId, environmentId?, actorId, action, targetType, targetId, details?: v.any()}`. Index `by_project [projectId]`.
  - `action` values used in Phase 0: `project.create`, `locales.update`, `schema.apply`, `entry.create`, `entry.publish`, `entry.unpublish`, `entry.delete`.

**`convex/lib/`** (internal helpers):
- **`errors.ts`**
  - `fail(code, message, details?)` throws `ConvexError({code, message, details})`.
  - Codes: `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `INVALID_SCHEMA`, `STALE_CHANGESET`, `CONFIRMATION_REQUIRED`, `VALIDATION_FAILED`, `UNIQUE_VIOLATION`, `SINGLETON_EXISTS`, `LOCALE_IN_USE`, `DOCUMENT_TOO_LARGE`.
- **`auth.ts`**: `requireUserId(ctx): Promise<string>` calls `getAuthUserId(ctx)` and fails with `UNAUTHENTICATED` when it returns null. In 2.x the token subject is the session id, and `getAuthUserId` resolves it to the user.
- **`access.ts`**
  - Permission constants:
    - `project:admin`, `members:manage`, `settings:write`, `schema:write`
    - `content:read`, `content:create`, `content:update`, `content:delete`, `content:publish`
  - `SYSTEM_ROLES` (key → name → permissions):
    - owner and admin → all permissions;
    - developer → everything except `project:admin` and `members:manage`;
    - editor → all `content:*`;
    - contributor → `content:read`, `content:create`, `content:update`;
    - viewer → `content:read`.
  - `requirePermission(ctx, projectId, permission)` returns `{userId, member}`. Instance owners and admins pass every check. Non-members get `NOT_FOUND`, so private projects don't leak. Members without the permission get `FORBIDDEN`.
- **`snapshot.ts`**: `loadSnapshot(ctx, environmentId)` returns `SchemaSnapshot` (built from `models` + `enumerations` rows). `getModelByApiId(snapshot, apiId)` returns the model or fails with `NOT_FOUND`.
- **`entryStore.ts`**
  - `writeStageDocs(ctx, {entry, stage, neutral, localizedByLocale})` upserts the `"*"` document and each locale document. Before each write it checks size: if `JSON.stringify(data).length > 900_000`, fail with `DOCUMENT_TOO_LARGE`. Each write sets `searchText` and `updatedAt`, then calls `reindex`.
  - `reindex(ctx, doc, model)` deletes the doc's `fieldIndex` rows (`by_entry`, stage, locale) and its `entryReferences` rows (`by_from`), then inserts fresh rows from `indexValues` and the reference values.
  - `readMerged(ctx, entryId, stage, localeChain)` returns `{neutral, localized, presentLocales}`. For each localized field it takes the value from the first locale in the chain whose document has that field.
  - `assertUnique(ctx, model, stage, locale, data, entryId)` runs a `by_value` eq lookup with `.take(2)` for each unique field. Any hit with a different `entryId` fails with `UNIQUE_VIOLATION` and `details: {field: apiId, value}`.
  - `deleteEntryEverywhere(ctx, entryId)`.

**Public functions.** Every one calls `requirePermission`, and every args validator uses the `v.*` validators from `@tessera-cms/core`.
- **`instance.ts`**: `ensureMember` mutation, called by the Studio after sign-in. It inserts `instanceMembers` with role `owner` if the table is empty, otherwise `member`. It is idempotent.
- **`projects.ts`**
  - `list` query: the projects the caller is a member of; instance owners and admins see all.
  - `getBySlug` query.
  - `create` mutation `{name, slug}`. Requires an instance role of owner or admin; members get `FORBIDDEN`.
    - Slug must match `/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/`; a taken slug fails with `CONFLICT`.
    - It inserts the project, the 6 system roles, an owner membership for the caller, and environment `main` with:
      - `isPrimary:true`, `schemaVersion:0`, `defaultLocale:"en"`;
      - `locales:[{code:"en", displayName:"English", fallbacks:[]}]`;
      - `stages:[{apiId:"DRAFT", displayName:"Draft", color:"#64748b", system:true}, {apiId:"PUBLISHED", displayName:"Published", color:"#16a34a", system:true}]`.
    - Writes an audit log entry.
- **`environments.ts`**
  - `listByProject` query.
  - `updateLocales` mutation `{environmentId, defaultLocale, locales}`. Requires `settings:write`.
    - Codes must match `/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/` and be unique.
    - The default locale must be in the list.
    - Fallbacks must reference other listed codes, with no self-reference and no cycles.
    - Removing a code that still has `entryDocuments` (`by_env_locale` `.first()`) fails with `LOCALE_IN_USE`.
    - Writes an audit log entry.
- **`models.ts`**: `getSnapshot` query `{environmentId}` returns `{snapshot, schemaVersion}`. Requires `content:read`.
- **`changesets.ts`**
  - `propose` mutation `{environmentId, title, source, ops}`. Requires `schema:write`.
    - Runs `applyOps(loadSnapshot, ops)` as a dry run. A `SchemaError` fails with `INVALID_SCHEMA` and `details: issues`.
    - Inserts a draft changeset with `baseSchemaVersion = env.schemaVersion` and `destructive = ops.some(isDestructiveOp)`.
    - Returns its id.
  - `apply` mutation `{changesetId, confirmDestructive: boolean}`. Requires `schema:write`.
    - The changeset must have status `draft`, else `CONFLICT`.
    - `env.schemaVersion !== baseSchemaVersion` fails with `STALE_CHANGESET`.
    - A destructive changeset without `confirmDestructive` fails with `CONFIRMATION_REQUIRED`.
    - Otherwise it applies the ops, upserts or deletes `models` and `enumerations` rows to match the new snapshot, increments `schemaVersion`, sets status `applied`, and writes an audit log entry.
    - It then schedules data maintenance with `ctx.scheduler.runAfter(0, internal.maintenance.*)`:
      - `deleteModel` → `purgeModel`;
      - `deleteField` → `purgeField`;
      - `filterable` turned on → `reindexField`;
      - `filterable` turned off → `purgeFieldIndex`;
      - `localized` toggled → `relocalizeField`. For every stage: false→true moves the value from the `"*"` document into the default-locale document; true→false moves the default-locale value into the `"*"` document and deletes the field from every other locale document.
  - `discard` mutation.
  - `list` query `{environmentId, status?}`.
- **`maintenance.ts`**: internal mutations `purgeModel`, `purgeField`, `reindexField`, `purgeFieldIndex`, `relocalizeField`.
  - Each processes 200 documents per run with `.paginate({numItems:200, cursor})` and reschedules itself with the next cursor until `isDone`.
  - They are idempotent.
- **`entries.ts`** (the boundary uses apiIds; storage uses field ids):
  - `create` mutation `{environmentId, modelApiId, locale?, data}`. Requires `content:create`.
    - The model kind must not be `component`.
    - A singleton that already has an entry fails with `SINGLETON_EXISTS`.
    - Fields absent from `data` get their `initialValue`.
    - A `slug` field that is empty and has `config.slugSourceFieldId` is generated from the source field's value. The value is lowercased and NFKD-normalized, combining marks are stripped, every run of `[^a-z0-9]` becomes `-`, and leading and trailing `-` are trimmed. The same rule applies on `update` when the slug is still empty.
    - `validateEntryData` runs in draft mode; failures give `VALIDATION_FAILED` with `details.errors`.
    - Reference targets must exist with an allowed `modelId`, else `VALIDATION_FAILED` with code `type`.
    - Splits the input with `splitByLocalization`: non-localized fields go into the `"*"` document, localized fields into the locale document.
    - Writes the `entries` row (`revision:0`) and the DRAFT documents: `"*"` plus `locale ?? defaultLocale`, which must be configured on the environment.
    - Writes an audit log entry and returns the entry id.
  - `update` mutation `{entryId, locale, data}`. Requires `content:update`.
    - Applies a partial merge per field and runs the same validation.
    - Non-localized fields go into the DRAFT `"*"` document and localized fields into the DRAFT `locale` document.
    - Creates the locale document if it is missing (the locale must be configured on the environment).
  - `get` query `{entryId, stage, locale}`. Requires `content:read`. Returns `null` when the entry doesn't exist in that stage. Otherwise it returns:
    - `id`, `modelApiId`, `stage`, `locale`;
    - `createdAt` (`_creationTime`), `updatedAt`, `publishedAt`;
    - `localizations` (the locales present);
    - `documentInStages` (the stages whose `"*"` document exists);
    - `data` keyed by apiId.
    - The locale chain is the requested locale followed by its configured `fallbacks`, in order.
  - `list` query `{environmentId, modelApiId, stage, locale, paginationOpts, order?: "updatedAt_DESC"|"updatedAt_ASC", where?: {field: apiId, op: "eq"|"gt"|"gte"|"lt"|"lte", value}}`. Requires `content:read`.
    - Without `where`: paginate `entryDocuments.by_list` with `locale "*"` in the given order, then merge each item's locale data.
    - With `where`: the field must be `filterable`, else `VALIDATION_FAILED`. Paginate `fieldIndex.by_value` over the range, using locale = the requested locale if the field is localized, else `"*"`. Items come back in value order.
    - Returns the standard Convex pagination result, whose items have the same shape as `get`.
    - `paginationOpts.numItems` is capped at 100.
  - `publish` mutation `{entryId, locales?: string[], toStage?: string = "PUBLISHED"}`. Requires `content:publish`.
    - `toStage` must exist and must not be `DRAFT`.
    - `locales` defaults to every locale that has a DRAFT document.
    - Runs publish-mode validation on the merged data for each locale.
    - Runs `assertUnique` against the target stage: once for the `"*"` part (unique non-localized fields), and once per published locale for unique localized fields.
    - Copies the DRAFT `"*"` document and the selected locale documents into the target stage, reindexing them.
    - Increments `entries.revision` and inserts one `entryVersions` row per copied document.
    - Sets `publishedAt` (and `firstPublishedAt` if unset) and writes an audit log entry.
  - `unpublish` mutation `{entryId, fromStage?: "PUBLISHED", locales?}`. Requires `content:publish`. Without `locales` it deletes every document of the stage, including `"*"`. With `locales` it deletes only those locale documents. Index and reference rows are deleted too. Writes an audit log entry.
  - `remove` mutation `{entryId}`. Requires `content:delete`. Deletes the entry's documents, index rows, reference rows and versions in every stage, plus the `entries` row. Writes an audit log entry.
  - `versions` query `{entryId}`. Returns revision, stage, locale, `_creationTime` and createdBy, newest first.
  - `search` query `{environmentId, modelApiId, stage, locale, text}`. Uses `withSearchIndex("search_text")` filtered on all 4 filter fields and returns `.take(20)` items in the `get` shape.

Tests (`convex/*.test.ts`) use `newBackend()` from `test/setup.ts`. It calls `convexTest(schema, modules)` and registers the Convex Auth core, password and username components. `signUp(t, name)` signs up for real and returns `t.withIdentity(sessionIdentity(tokens))`. Vitest loads Argon2id's `.wasm` through `vite-plugin-wasm-module` and sets `CONVEX_CLOUD_URL`. Cases are listed under Verification.

### Step 4a — `packages/convex-solid` (`@tessera-cms/convex-solid`): Convex + TanStack Solid Query + Convex Auth bindings
- **Package setup:**
  - Consumed as source, with `exports` pointing at `./src/index.ts`.
  - Dependencies: `convex`, `@convex-dev/auth` and `@tanstack/solid-query`, with `solid-js` as a peer.
  - Scripts: `typecheck`, `test`.
- **`ConvexQueryClient`** mirrors the API of `@convex-dev/react-query`, so the router wiring follows the official Convex + TanStack docs:
  - `new ConvexQueryClient(url)` wraps `ConvexClient` from `convex/browser`.
  - `connect(queryClient)` subscribes to the query cache.
    - When the first observer is added for a `["convexQuery", fnName, args]` key, it opens `client.onUpdate(fn, args, …)` and pushes every result into the cache with `queryClient.setQueryData`.
    - When the query is removed from the cache, it closes the subscription.
  - `hashFn()` and `queryFn()` are passed into the `QueryClient` defaults.
- **`convexQuery(fnRef, args | "skip")`** returns solid-query options with `staleTime: Infinity`.
- **Mutations:** `useConvexMutation(fnRef)` returns an async function, for use with solid-query's `useMutation({ mutationFn })`.
- **`createPaginatedQuery(fnRef, args, {initialNumItems})`** is the Solid equivalent of `usePaginatedQuery`:
  - It holds one subscription per page, chained by `continueCursor`, and exposes `results`, `status` and `loadMore(n)`.
  - It honors `splitCursor`/`pageStatus` splits.
  - If the installed `convex` exports a framework-agnostic paginated client, wrap that instead.
- **Auth:** `ConvexAuthProvider` wraps `AuthClient` from `@convex-dev/auth/browser` (SPA mode, localStorage `TokenStorage`) with the `api.auth.refreshSession`, `api.auth.signOut` and `api.auth.isAuthenticated` references, and calls `client.setAuth(fetchToken)`. Sign-up and sign-in call `signUpWithUsernamePassword` / `signInWithUsernamePassword` and hand the returned tokens to the `AuthClient`.
  - `useConvexAuth()` returns the accessors `isLoading()` and `isAuthenticated()`.
  - `useAuthActions()` returns `{ signIn, signOut }`.
  - Read the exact `AuthClient` API from the installed `dist/browser/sessionManager.d.ts` at implementation time.
- **Test (`src/queryClient.test.ts`)** uses a fake `ConvexClient`:
  - An `onUpdate` callback updates the cached data of the matching key.
  - Removing the query from the cache unsubscribes.
  - Two observers of the same key share one subscription.

### Step 4b — `packages/ui` (`@tessera-cms/ui`): Tessera's component kit on ui-sdk
- **Package setup:**
  - Dependencies: `@ui-sdk/solid` and `@ui-sdk/core` (catalog-pinned, exact beta), Tailwind v4, with `solid-js` as a peer.
  - Install the ui-sdk agent skill (`npx skills@latest add vercel-labs/ui --skill ui-sdk`) so coding agents build components from behaviors correctly.
- **`src/styles.css`:** the Tailwind v4 `@theme`, with CSS variables for color, radius and spacing, and dark mode driven by ui-sdk `Preferences` data attributes.
- **Styled wrappers** (ui-sdk components are unstyled) for the P0 Studio:
  - Inputs: `Button`, `Field`, `Label`, `Input`, `PasswordInput`, `Textarea`, `NumberInput`, `Checkbox`, `Switch`.
  - Choosers: `Select` (single and multiple), `Combobox` (multiple, used for "allowed models"), `DatePicker`, `DateInput`, `TimeInput`.
  - Overlays and navigation: `Dialog`, `AlertDialog` (destructive confirms), `Tabs`, `SegmentedControl` (stage toggle), `Menu`, `Toast` (plus a `toast()` helper).
  - Display: `Timeline` (versions list), plus plain-element `Badge` and `Table` styles (used with `<For>` in P0, and with `@tanstack/solid-table` v10 later).
  - Every wrapper requires an accessible name (a label or `aria-label`). This serves screen readers and is also what lets the ui-sdk agent bridge (AI-10, Phase 1) find each control.
- No tests. Its behavior is ui-sdk's, and it is exercised through the Studio end-to-end.

### Step 4c — `apps/studio` (`@tessera-cms/studio`): minimal Studio over the core model (TanStack Start + Solid)
- **Scaffold and wiring:**
  - Scaffold from TanStack's Solid 2 example: `npx gitpick TanStack/router/tree/solid-router-v2-pre/examples/solid/start-basic-solid-query apps/studio`. Then switch its dependencies to `catalog:`.
    - It already wires `@solidjs/vite-plugin` and Tailwind v4.
    - The plugin order is `[tailwindcss(), tanstackStart(), viteSolid({ ssr: true })]`; the Solid plugin must come after Start's.
    - Drop the example's `nitro()` plugin in P0. Self-host packaging comes in P1.
    - The docs' `npx @tanstack/cli create --framework solid` scaffolds the Solid 1 (v1) line, so it isn't used.
  - Add `convex`, `@tanstack/solid-query`, `@tanstack/solid-router-ssr-query`, `@tanstack/form-core`, `zod`, and the workspace packages `@tessera-cms/backend`, `@tessera-cms/core`, `@tessera-cms/convex-solid` and `@tessera-cms/ui`. Import `@tessera-cms/ui/styles.css` in the root route.
  - `src/lib/form.ts`: `createForm(opts)` wraps `new FormApi(opts)` from `@tanstack/form-core` **1.33.6** (the 2.0 alpha's API is undocumented, so the fallback below was taken). It mounts in `onSettled` and mirrors `form.store` into a Solid signal through `store.subscribe`. Field state is read from the form's values, with server errors (`setErrors`) in a separate signal; there is no `createField`/`FieldApi` wrapper. Only the APIs the Studio uses are covered: values, `setValue`, field errors, `submit`, `reset`, `isSubmitting`.
  - `vite.config.ts`: if `VITE_CONVEX_URL` isn't set, read `../../packages/backend/.env.local` with `loadEnv(mode, backendDir, "")`, and set `define["import.meta.env.VITE_CONVEX_URL"]` to `CONVEX_URL ?? VITE_CONVEX_URL`.
  - `src/router.tsx`: `getRouter()` creates the `ConvexQueryClient` (from `@tessera-cms/convex-solid`) and a `QueryClient` with `queryKeyHashFn: convexQueryClient.hashFn()`, `queryFn: convexQueryClient.queryFn()` and `staleTime: Infinity`.
    - It calls `connect` and puts `{queryClient, convexQueryClient}` in the router context.
    - It sets `Wrap` to `<ConvexAuthProvider client={convexQueryClient.convexClient}>` inside `<QueryClientProvider>`.
    - It finishes with `setupRouterSsrQueryIntegration`.
  - Import the API from `@tessera-cms/backend/convex/_generated/api`. Put the `convexQuery` factories in `src/lib/queries/*.ts`.
- **Routes** (`src/routes/`):
  - Every route under `_authed` has `ssr: false`.
  - `_authed.tsx` (`ssr: false`) renders a guard component:
    - It reads `useConvexAuth()`.
    - While loading, it shows a spinner.
    - When unauthenticated, it renders `<Navigate to="/sign-in" />`.
    - When authenticated, it calls `instance.ensureMember` once (in `onMount`/`createEffect`) and then renders `<Outlet />`.
  - `sign-in.tsx`: a form built with `createForm` (`src/lib/form.ts`, over `@tanstack/form-core`) plus Zod (username; password ≥ Convex Auth's minimum), on `Field` + `Input` + `PasswordInput`, with sign-in and sign-up `Tabs`. It calls the username + password sign-up/sign-in through `@tessera-cms/convex-solid` and shows the method's `userError` codes (e.g. `USERNAME_TAKEN`, `INVALID_CREDENTIALS`).
  - `_authed/index.tsx` redirects to `/projects`.
  - `_authed/projects/index.tsx`: the project list plus a "New project" `Dialog` (name, plus a slug auto-derived from the name and editable). `CONFLICT` and `FORBIDDEN` errors are shown as `Toast`s.
  - `_authed/projects/$slug.tsx`: the layout, with a sidebar (Schema, Content → one link per non-component model). `_authed/projects/$slug/index.tsx` redirects to `schema`.
    - Search params are validated with Zod: `{ env: string = "main", locale?: string }`.
    - The loader runs `ensureQueryData` for the project and the snapshot.
  - `_authed/projects/$slug/schema.tsx`:
    - Lists models (kind `Badge`) and enumerations. The selected model is the search param `model`.
    - The field table shows apiId, type, flags (req, unique, loc, filter, search) and list.
    - The "Add model" `Dialog` takes displayName, apiId (auto-camelCase from the display name), pluralApiId and kind (`Select`).
    - The "Add field" `Dialog` takes type (`Select`), displayName, apiId and the flags (`Switch`). It also takes type-specific config: allowed models/components (`Combobox` multiple), an enumeration `Select`, and min/max/regex validations.
    - The "Delete field" button opens an `AlertDialog`.
    - Every action calls `changesets.propose` and then `changesets.apply` with `source:"ui"`. Destructive applies pass `confirmDestructive:true` only after the `AlertDialog` is confirmed.
    - `INVALID_SCHEMA` issues are rendered inline in the dialog.
  - `_authed/projects/$slug/content/$modelApiId/index.tsx`:
    - An entries table (`<For>` over `@tessera-cms/ui` table styles; `@tanstack/solid-table` v10 replaces it once released) with columns: title field (or id), updatedAt, and stage badges from `documentInStages`.
    - Data comes from `createPaginatedQuery(api.entries.list, args, {initialNumItems: 25})` (from `@tessera-cms/convex-solid`), with a "Load more" button.
    - A stage `SegmentedControl` (DRAFT/PUBLISHED) and a locale `Select` from the environment's locales.
    - A "New entry" button that navigates to `$entryId = "new"`.
  - `_authed/projects/$slug/content/$modelApiId/$entryId.tsx`: the entry editor, generated from the model with `createForm` (TanStack `form-core`). With `$entryId === "new"` it is in create mode; the entry is created on its first save, and the page moves to its URL once the whole action (save, or save + publish) succeeds, so inline errors survive. Widgets by field type, all from `@tessera-cms/ui`:
    - string, slug, email, url → `Input`;
    - text, markdown → `Textarea`;
    - int, float → `NumberInput`;
    - boolean → `Switch`;
    - date → `DatePicker`;
    - datetime → `DateInput` + `TimeInput`, combined into an ISO UTC string;
    - enum → `Select` (with `multiple` when `list`);
    - every other type, and any `list` of non-enum → a JSON `Textarea` that is parsed on submit and shows an inline error when the JSON is invalid. Rich text, reference pickers and component editors arrive in Phase 1.
  - Entry editor buttons: Save draft (`entries.update` or `entries.create`), Publish, Unpublish, Delete (`AlertDialog`). `VALIDATION_FAILED` errors are mapped to `Field` errors by `path`; `UNIQUE_VIOLATION` is shown on its field. A versions `Timeline` sits in the sidebar.
- **Scripts:** `dev: vite dev`, `build: vite build`, `typecheck: tsc --noEmit`.

### Step 5 — Docs (independent of steps 1–4)
Write these files with the content in the sections below:
- `docs/FEATURES.md`: section **Content: docs/FEATURES.md**
- `docs/ARCHITECTURE.md`: section **Content: docs/ARCHITECTURE.md**
- `docs/ROADMAP.md`: section **Content: docs/ROADMAP.md**
- `docs/COMPETITIVE-RESEARCH.md`: section **Content: docs/COMPETITIVE-RESEARCH.md**

If the session artifacts `local://research-hygraph.md`, `local://research-sanity-contentful.md`, `local://research-oss-payload-strapi-directus.md`, `local://research-market-others.md` and `local://research-convex.md` are readable, also copy them verbatim into `docs/research/`, keeping the same file names. If they aren't readable, skip this.

## Critical files & anchors
| File | Why it matters |
|---|---|
| `packages/core/src/applyOps.ts` | Every authoring surface (UI, CLI, agent) funnels through it. Its invariants are the schema contract. |
| `packages/core/src/diff.ts` | The `applyOps(a, diffSchemas(a,b)) == b` property is what code↔UI sync relies on. |
| `packages/backend/convex/schema.ts` | The fixed generic schema. Indexes can't be added at runtime, so its index list is load-bearing. |
| `packages/backend/convex/lib/entryStore.ts` | The `"*"` neutral document plus locale documents, `fieldIndex` and `entryReferences` maintenance. Every content write goes through it. |
| `packages/convex-solid/src/queryClient.ts` | Convex subscriptions → TanStack Solid Query cache, plus Convex Auth for Solid. Every Studio query depends on it. |
| `apps/studio/src/router.tsx` | Convex, Query and Auth wiring. Every route depends on it. |

## Verification
Run from `/Users/johnlong/Code/cms` after the last edit:
1. `pnpm install`.
2. `pnpm --filter @tessera-cms/backend codegen`. With no deployment configured, this auto-provisions a local anonymous backend in non-interactive shells. If it doesn't, run `cd packages/backend && npx convex dev --once` first.
3. `pnpm typecheck` (Turborepo): passes in all 5 packages (`core`, `backend`, `convex-solid`, `ui`, `studio`).
4. `pnpm lint`: passes.
5. `pnpm test`: all green. Required test cases:
   - **core `applyOps.test.ts`:** rejects each of the following, each with a specific `issues[].message`:
     - a duplicate model apiId;
     - a reserved field apiId (`id`);
     - an invalid apiId (`1abc`);
     - a reference whose target is a component;
     - a component whose target is a model;
     - a self-containing component;
     - 65 filterable fields;
     - `unique` without `filterable`;
     - a non-string title field;
     - deleting an enumeration that is still referenced;
     - `reorderFields` with a missing id.
     - It accepts a valid blog schema (Post, Author, SEO component, Category enum).
     - `isDestructiveOp` is true for deleteField and false for addField.
   - **core `diff.test.ts`:** the round-trip `applyOps(a, diffSchemas(a,b))` deep-equals `b` for:
     - empty → blog;
     - blog → blog with a renamed field apiId;
     - blog → reordered fields;
     - blog → a deleted model;
     - blog → a new model referencing another new model.
   - **core `validateEntry.test.ts`:**
     - A missing required field passes in draft mode and fails in publish mode (`required`).
     - A regex mismatch gives `pattern`.
     - An unknown enum value gives `enumValue`.
     - List `minItems`/`maxItems`.
     - A nested component error has path `seo.metaTitle`.
     - An unknown key gives `unknownField`.
     - An invalid datetime without `Z` gives `type`.
   - **backend `projects.test.ts`:**
     - The first `ensureMember` gives owner and the second user gets member.
     - `create` seeds 6 roles and the `main` environment with DRAFT/PUBLISHED.
     - A member-role user's `create` fails with `FORBIDDEN`.
     - A duplicate slug fails with `CONFLICT`.
     - A non-member's `getBySlug` fails with `NOT_FOUND`.
   - **backend `changesets.test.ts`:**
     - propose+apply creates models and `schemaVersion` becomes 1.
     - Applying a second draft created at base 0 fails with `STALE_CHANGESET`.
     - deleteField without confirm fails with `CONFIRMATION_REQUIRED`. With confirm it succeeds, and after `t.finishAllScheduledFunctions(vi.runAllTimers)` no `entryDocuments.data` contains the field id and no `fieldIndex` row has it.
     - Turning `filterable` on for an existing field backfills `fieldIndex` rows.
   - **backend `entries.test.ts`:**
     - create → get(DRAFT, en) returns the data by apiId; get(PUBLISHED) returns `null`.
     - Locale fallback: with environment locales `en` and `de` (fallbacks `["en"]`), a `de` document missing the localized `title` returns the `en` title.
     - publish with a missing required field fails with `VALIDATION_FAILED`, and the path is the field's apiId.
     - Publishing two entries with the same unique `slug` fails on the second with `UNIQUE_VIOLATION`.
     - `list` with `where {field:"slug", op:"eq"}` on PUBLISHED returns exactly the one entry.
     - `list` with `where` on a non-filterable field fails with `VALIDATION_FAILED`.
     - unpublish removes the entry from the PUBLISHED list.
     - A second singleton create fails with `SINGLETON_EXISTS`.
     - `updateLocales` removing `de` while a `de` document exists fails with `LOCALE_IN_USE`.
     - A viewer-role user's `create` fails with `FORBIDDEN`.
     - `versions` lists 2 rows (`"*"` and `en`) after one publish.
   - **convex-solid `queryClient.test.ts`:** the three cases in Step 4a.
6. **Manual end-to-end in the browser.**
   - Start `pnpm dev`: Turborepo runs `convex dev` (backend) and `vite dev` (studio). Before the first run, set up the Convex Auth env vars on the dev deployment per its setup command.
   - Open the Studio URL Vite prints, in a new browser tab, and do the following:
     1. Sign up as `owner`.
     2. Create project "Demo".
     3. On Schema, add model `Post`, then add fields:
        - `title` (string, required, filterable, title);
        - `slug` (slug, unique);
        - `publishedOn` (date).
     4. On Content → Post, create an entry, save the draft and publish it. The PUBLISHED badge should appear.
     5. Create a second entry with the same slug and publish it. An inline slug error should appear.
     6. Delete the `publishedOn` field and confirm. The editor should no longer show it.
   - Take a screenshot of the entries table showing the published badge.

## Assumptions & contingencies
- **Convex Auth 2.x setup differs from the Step 3 description** (component vs. `authTables`, provider import paths): follow the official 2.x setup docs exactly. Keep `requireUserId` as the only code that reads identity.
- **Solid 2 compatibility:** the ui-sdk Solid package requires Solid 2, and the TanStack Solid 2 packages are RCs.
  - If `@tanstack/form-core@2.0.0-alpha.3` (the v2 API, with docs still being written) blocks the adapter, use `@tanstack/form-core@1.33.6`. Report it.
  - If `@tanstack/solid-table` v10 ships before implementation, use it instead of `<For>`.
  - Report any fallback in the final summary.
- **pnpm 12 release-age policy (`minimumReleaseAge` 1440) blocks a version** (e.g. `typescript@7.1.1-rc` or a fresh `@ui-sdk/*` beta): stop and ask the user. Don't change or exclude the policy (this is ui-sdk's own instruction).
- **The gitpick example path moves** (the `solid-router-v2-pre` branch merges or is renamed): use the same example from `TanStack/router` `main` if it is on Solid 2 there; otherwise hand-write `vite.config.ts`, `src/router.tsx` and `src/routes/__root.tsx` from it.
- **TanStack or ui-sdk packages have newer pre-releases than the APIs described:** follow their current docs. The architecture conventions stay the same.
- **The size guard `JSON.stringify(data).length > 900_000`** stays below Convex's 1 MiB per-document limit. If the Convex size helpers (`getConvexSize`) are exported by the installed `convex` version, use them instead, with the same 900 KB threshold.
- **Product name "Tessera":** if the user later renames, it's a mechanical find/replace of `Tessera`/`@tessera`.

## Content: docs/FEATURES.md
Write the fenced block below to `docs/FEATURES.md` verbatim, without the outer `~~~~` fence lines.

~~~~markdown
# Tessera Feature Catalog

Tessera is an open-source (MIT) headless, GraphQL-native, federated CMS built on Convex. This catalog is the product scope. It covers full parity with Hygraph and the best features found across the headless CMS market (research date 2026-12-05). Unlike competitors, **every feature is free and self-hostable, with no plan gating.**

**Legend**
- Phase: `P0` scaffold (done), `P1` MVP, `P2` Hygraph parity, `P3` beyond parity. See [ROADMAP.md](./ROADMAP.md).
- Origin:
  - `H` Hygraph parity
  - `S` Sanity, `C` Contentful, `PL` Payload, `ST` Strapi, `D` Directus, `SB` Storyblok, `PR` Prismic, `DA` DatoCMS, `CS` Contentstack, `K` Kontent.ai, `B` Builder.io, `W` Webiny, `E` EmDash, `AG` Agility
  - `N` new, found in no competitor

## 1. Content modeling
| ID | Feature | Origin | Phase |
|---|---|---|---|
| MOD-01 | Models (collections), with apiId, plural apiId, display name, description and title field | H | P0 |
| MOD-02 | Singletons: one-entry models for settings, home page and navigation | S, PL | P0 |
| MOD-03 | Components: reusable field groups embedded in entries, nestable, with cycle detection | H | P0 |
| MOD-04 | Modular components / block lists: a field accepting a union of components (page-builder slices) | H, SB, PR | P0 (data), P1 (editor) |
| MOD-05 | Enumerations, with stable value ids so renames are safe | H | P0 |
| MOD-06 | References: one-way and two-way, 1:1/1:n/n:m, and union references to multiple models | H | P0 (one-way), P1 (two-way inverse fields) |
| MOD-07 | Taxonomies: hierarchical term trees with `_descendants_of` filtering and AI auto-tagging | H, C, K | P2 |
| MOD-08 | Stable ids for models, fields and values: renaming an apiId never touches content | N | P0 |
| MOD-09 | Schema changesets: every schema edit is a reviewable plan (ops + diff) with stale-plan protection and explicit confirmation for destructive ops | H (CLI plan/apply), N (unified for UI, code and agent) | P0 |
| MOD-10 | Visual schema builder with drag-and-drop field ordering, field groups/tabs and a relationship graph view | H, D | P1 |
| MOD-11 | Model Copilot: an agent that designs and edits the schema from natural language, existing JSON/CSV/URL samples or competitor exports, and outputs a changeset for human review | N | P1 |
| MOD-12 | Schema import from another project or a template, renaming on conflicts | H | P2 |
| MOD-13 | Starter templates: blog, docs, marketing site, ecommerce catalog, multi-brand | H, PL | P1 |
| MOD-14 | Conditional fields: show or require a field based on another field's value | PL, D | P2 |
| MOD-15 | Computed / virtual fields: read-only derived values (formula over other fields) exposed in the API | PL | P3 |
| MOD-16 | Hierarchies: parent/child trees for pages and folders, with breadcrumbs and full path in the API | PL (4.0), AG | P2 |
| MOD-17 | Schema linting: Copilot flags anti-patterns such as deep nesting, unindexed filter fields and missing title fields | N | P2 |

## 2. Field types
| ID | Type | Notes | Origin | Phase |
|---|---|---|---|---|
| FT-01 | String | single line | H | P0 |
| FT-02 | Text | multi-line | H | P0 |
| FT-03 | Markdown | MDX-capable | H | P0 |
| FT-04 | Slug | source field (P0); templates from other fields, including related fields via dot paths (P1); unique | H | P0 / P1 |
| FT-05 | Rich text | ProseMirror/Tiptap JSON; API output as AST, HTML, Markdown and plain text; embeds of entries, assets and components; tables | H, S, PL | P0 (storage), P1 (editor + outputs) |
| FT-06 | Integer, Float | | H | P0 |
| FT-07 | Boolean | | H | P0 |
| FT-08 | Date, DateTime | DateTime stored as UTC ISO | H | P0 |
| FT-09 | JSON | optional JSON Schema validation | H, N | P0 (JSON Schema validation P2) |
| FT-10 | Color | hex/rgba/css output | H | P0 |
| FT-11 | Location | lat/lng, plus a `distance(from:)` API field | H | P0 (geo queries P2 via the Geospatial component) |
| FT-12 | Email, URL | | PL, D | P0 |
| FT-13 | Enumeration | single or multi | H | P0 |
| FT-14 | Reference | single or multi; union | H | P0 |
| FT-15 | Component | single, multi or modular | H | P0 |
| FT-16 | Asset | single or multi; allowed MIME types; dimension constraints | H | P1 |
| FT-17 | Taxonomy | | H | P2 |
| FT-18 | Remote field | REST/GraphQL, templated from entry values | H | P2 |
| FT-19 | Code | with a language setting | PL | P2 |
| FT-20 | Video | Mux/Cloudflare Stream adapter; HLS URL, poster and duration | DA | P3 |
| FT-21 | External reference | pick records from Shopify, commercetools, Stripe or any remote source | C, H | P2 |

## 3. Field settings & validation
- **FS-01 (P0):** required (enforced on publish), unique (enforced per stage), list, localized, visibility (readWrite, readOnly, hidden, apiOnly), initialValue. Origin: H.
- **FS-02 (P0):** validations: min/max length, regex with flags and custom message, numeric range, list min/max items, allowed enum values. Origin: H.
- **FS-03 (P1):** reference count rules and asset rules (MIME, size, dimensions). **Enforced by the API, not just shown as Studio warnings**, which Hygraph does not do. Origin: N.
- **FS-04 (P0):** filterable and searchable flags per field, controlling which fields can be indexed and queried. Origin: N.
- **FS-05 (P1):** migrationValue, used to fill existing entries when a field becomes required. Origin: H.
- **FS-06 (P1):** help text, placeholder and per-field AI instructions. Origin: H, PL (4.0 agent instructions).
- **FS-07 (P2):** custom validation functions: sandboxed TypeScript in an extension, running server-side. Origin: S, PL.
- **FS-08 (P2):** deprecation flag. The API field gets the `@deprecated` directive and the Studio shows a warning. Origin: N.

## 4. Content editing (Studio)
- **ED-01 (P0→P1):** form editor generated from the model, with field groups and tabs, a sidebar (info, stages, localizations, versions, preview, releases, workflow) and keyboard save. Origin: H.
- **ED-02 (P1):** rich text editor (Tiptap) with slash menu, embeds, tables, links, paste sanitization against the allowed schema, and Markdown shortcuts. Origin: PL, H.
- **ED-03 (P1):** reference picker with search, inline "create new", and a stacked nested-entry editor. Origin: SB (Stack view), C.
- **ED-04 (P1):** block/component list editor with presets (pre-filled blocks with screenshots), duplicate, reorder and collapse. Origin: SB, PR.
- **ED-05 (P1):** content table views with saved views (columns, filters, sort), shared or personal, view groups, inline cell editing and bulk actions (publish, unpublish, delete, change stage, set field). Origin: H, D.
- **ED-06 (P1):** CmdK command menu, global search, recent items, favorites. Origin: H.
- **ED-07 (P1):** autosave drafts with debounce. Coalesced draft history (one snapshot per author per 5 minutes). Origin: S, PL.
- **ED-08 (P2):** version compare, a field-level diff showing only changed fields, and restore of the whole entry or a single field. Origin: H, S.
- **ED-09 (P2):** trash with soft delete and restore window. Origin: PL.
- **ED-10 (P2):** duplicate entry, copy entry to another project or environment, and entry templates. Origin: H.
- **ED-11 (P2):** Content Freeze: block edits or publishes for chosen models during a time window. Origin: H.
- **ED-12 (P2):** find and replace across entries with regex, previewed before apply. Origin: DA.
- **ED-13 (P2):** dashboard with widgets: recent edits, scheduled items, assigned tasks, translation status, content health. Origin: D, K.
- **ED-14 (P1):** dark mode, UI localization, WCAG 2.2 AA, on accessible ui-sdk behaviors (keyboard navigation, focus, screen-reader support). Origin: PL.
- **ED-15 (P3):** offline-tolerant editing, which works because Convex optimistic updates and the client queue edits. Origin: N.

## 5. Real-time collaboration
- **COL-01 (P1):** live presence: who is viewing or editing an entry, with field focus indicators. Origin: S, DA.
- **COL-02 (P2):** real-time co-editing of rich text via the Convex ProseMirror Sync component (OT). Structured fields use field-level patches with live updates. Origin: S, N (all on reactive Convex).
- **COL-03 (P1):** comments on entries and on individual fields, with @mentions and resolve. Origin: H, C, SB.
- **COL-04 (P2):** tasks and assignments with due dates. Origin: S, C.
- **COL-05 (P1):** notifications: in-app (live) and email (Resend component), plus a Slack app in P3. Origin: N.
- **COL-06 (P2):** activity feed per entry, model and project. Origin: N.

## 6. Localization
- **L10N-01 (P0):** unlimited locales (Hygraph caps at 2–80 and charges $150/month per extra locale). Field-level localization. Origin: H, N.
- **L10N-02 (P0):** an ordered fallback chain per locale. The API takes `locales: [de, en]` arguments and a `tessera-locales` header. Origin: H, C.
- **L10N-03 (P1):** locale-based publishing: publish or schedule chosen locales only. Origin: H, SB.
- **L10N-04 (P1):** copy a value from the default locale to all locales. Side-by-side locale editing. Origin: H.
- **L10N-05 (P1):** AI translation with project glossaries and brand voice, reviewed per field. Origin: H, S, CS.
- **L10N-06 (P2):** translation status dashboard (missing or outdated per locale), and outdated detection when the source locale changes after translation. Origin: SB, N.
- **L10N-07 (P2):** locale-scoped permissions and workflows per locale. Origin: H, SB, DA.
- **L10N-08 (P2):** XLIFF and CSV export/import for translation vendors, plus a translation-memory connector API. Origin: N.
- **L10N-09 (P1):** RTL editing support. Origin: N.

## 7. Publishing: stages, versions, scheduling, releases
- **PUB-01 (P0):** DRAFT and PUBLISHED system stages. Edits always go to DRAFT. Publish and unpublish per locale. Origin: H.
- **PUB-02 (P2):** custom stages (QA, staging and so on), unlimited (Hygraph allows 5), with colors. Roles can be restricted to publish to particular stages. Origin: H, N.
- **PUB-03 (P0):** a version snapshot on every publish, with revision numbers, plus `history` and `version(revision)` in the API. Retention is configurable, unlimited by default (Hygraph: 14–365 days). Origin: H, N.
- **PUB-04 (P2):** scheduled publish and unpublish per entry, with timezone and per locale. Origin: H, SB.
- **PUB-05 (P2):** releases: group entries (publish and unpublish actions) and run them now or on a schedule. They are **atomic up to the transaction budget (about 500 entries)**, against Hygraph's 50 items. Larger releases run in batches with an explicit "non-atomic" flag. Releases have a failure report, can be merged, and can be previewed with a "release perspective". Origin: H, S, SB, N.
- **PUB-06 (P1):** API filters `documentInStages_some/every/none` and `compareWithParent` to find outdated drafts. Origin: H.
- **PUB-07 (P2):** a scheduled view: calendar plus list, filterable as pending, completed or failed. Origin: H, D.
- **PUB-08 (P1):** publish validation runs every rule (required, unique, reference rules) and returns all errors at once. Origin: N.

## 8. Workflows & governance
- **WF-01 (P2):** custom workflows per model with steps. Each step sets which roles or tokens can act, whether entries are editable, a "return to" step, and "publish to" stages; publishing happens atomically when an entry moves into a step. Override roles. Origin: H.
- **WF-02 (P2):** workflow step transitions fire webhooks and automations. Origin: H.
- **WF-03 (P3):** AI agent steps inside workflows (translate, SEO review, compliance check) that produce reviewable suggestions. Origin: H, K.
- **WF-04 (P3):** due dates and SLAs on workflow steps, with reminders. Origin: N.
- **WF-05 (P3):** language-specific workflows. Origin: SB.
- **WF-06 (P2):** Brand Kit: voice, tone, glossary, banned terms and style rules. AI output must follow it, and it is also used to lint human-written content. Origin: CS, N (applied to human content).

## 9. Permissions, auth & security
- **SEC-01 (P0):** system roles: owner, admin, developer, editor, contributor, viewer. Origin: H.
- **SEC-02 (P1):** unlimited custom roles (Hygraph: Enterprise only, 30). Origin: H, N.
- **SEC-03 (P2):** content permissions:
  - Actions: read, readVersions, create, update, delete, publish, unpublish, transition, comment.
  - Scope: model, locale, stage (from/to) and environment.
  - Conditions are `where` filters, **including on localized fields**, which Hygraph can't do.
  - Origin: H, N.
- **SEC-04 (P2):** field-level read and write permissions. Origin: PL, D, W.
- **SEC-05 (P1):** API tokens (PATs): hashed, scoped per environment and role, expiring, read-only tokens, last-used timestamp, IP allowlist. Origin: H, S, DA.
- **SEC-06 (P1):** public (unauthenticated) API permissions per model and stage. Origin: H.
- **SEC-07 (P1):** granular management permissions, e.g. "can see project settings". Origin: H.
- **SEC-08 (P0→P1):** audit log of every schema, content, permission and token action. Unlimited retention, filterable, CSV/JSONL export (Hygraph: Enterprise only, 90 days). Origin: H, ST, N.
- **SEC-09 (P1):** sign-in with Convex Auth: password, magic link, OAuth (GitHub, Google, Apple, Discord), passkeys. Origin: N.
- **SEC-10 (P2):** enterprise SSO. OIDC goes through Convex Auth's custom OAuth/OIDC provider. SAML uses a self-hosted SAML-to-OIDC bridge (e.g. Ory Polis / SAML Jackson). SCIM user provisioning through an HTTP endpoint. Origin: H, C.
- **SEC-11 (P1):** member invitations by email, with role and project assignment. Origin: H.
- **SEC-12 (P1):** rate limiting per token and IP via the Convex Rate Limiter component. Query complexity budget. Origin: H, D.
- **SEC-13 (P2):** row-level security wrappers on every Convex function (convex-helpers RLS) as defense in depth. Origin: N.

## 10. Content APIs
- **API-01 (P1):** GraphQL Content API generated per environment from the schema. For each model:
  - Operations: `model(where)`, `models(where, orderBy, first, last, skip, before, after, locales, stage)` and `modelsConnection` (Relay).
  - Fields: `localizations`, `documentInStages`, `history`.
  - Origin: H.
- **API-02 (P1):** filter operators (Hygraph set):
  - Scalars: `_not`, `_in`, `_not_in`, `_lt`, `_lte`, `_gt`, `_gte`, `_contains`, `_not_contains`, `_starts_with`, `_ends_with` and their negations.
  - Lists: `_contains_all`, `_contains_some`, `_contains_none`.
  - References: `_every`, `_some`, `_none`.
  - Unions: `_empty`.
  - Logical: `AND`, `OR`, `NOT`.
  - Origin: H.
- **API-03 (P2):** filter extensions beyond Hygraph:
  - Case-insensitive `_contains_i`.
  - `_search` (full-text) and `_similar` (semantic).
  - Filters on rich-text plain text, list fields and component fields, which Hygraph cannot filter.
  - `_descendants_of` for taxonomies and hierarchies.
  - Origin: N.
- **API-04 (P1):** GraphQL mutations:
  - create, update, upsert, delete, publish and unpublish, with `where` on unique fields.
  - Batch `updateMany`, `deleteMany`, `publishMany` and `unpublishMany`.
  - Nested relation ops: `create`, `connect`, `update`, `upsert`, `disconnect`, `delete`, `set`.
  - Origin: H.
- **API-05 (P1):** REST Content API at `/api/rest/v1/{env}/{model}`:
  - Parameters: `where` (JSON), `select`, `populate` (depth-limited), `locale`, `stage`, cursor pagination.
  - An OpenAPI 3.1 spec is generated per environment.
  - Origin: PL, ST, D, N.
- **API-06 (P1):** live content SDK `@tessera-cms/client`: subscribe to any query over the Convex WebSocket and get instant updates on publish, with no polling or webhooks. Origin: S (Live Content API), N (built on reactive queries).
- **API-07 (P2):** Sync/CDC feed: `changesSince(cursor)`, ordered by commit timestamp, for static builds, search indexers and data warehouses. Origin: C (Sync API).
- **API-08 (P1):** Management API: GraphQL and REST over changesets, plus an SDK, covering schema, locales, stages, roles, webhooks and tokens. Origin: H.
- **API-09 (P1):** TypeScript typegen (`tessera typegen`) from the schema and from GraphQL operations. Origin: S, PR, PL.
- **API-10 (P2):** persisted/trusted queries (hash → query) for smaller GET URLs and lockdown mode. Origin: N.
- **API-11 (P1):** query complexity limits derived from Convex transaction limits, with clear error codes and request-size limits. Origin: H.
- **API-12 (P2):** `llms.txt` and an OpenAPI/GraphQL SDL download endpoint for agents. Origin: C, DA.

## 11. Caching & delivery
- **CDN-01 (P2):** GET-cacheable GraphQL and REST: `Cache-Control` with `s-maxage` and `stale-while-revalidate`, `ETag`, and surrogate keys per project, model and entry. Origin: H, DA.
- **CDN-02 (P2):** optional edge cache Worker (`packages/edge`, Cloudflare). Purges by surrogate key on publish via a Workpool job. Serves stale content when the origin errors (24 hours). Origin: H (high-performance endpoint).
- **CDN-03 (P2):** per-entry invalidation for single-entry queries, so editing one entry doesn't flush the whole cache. Origin: H.
- **CDN-04 (P3):** static export: a full JSON snapshot per environment and stage, for fully static hosting. Origin: N.

## 12. Content federation
- **FED-01 (P2):** remote sources:
  - REST with response types written in SDL, or GraphQL via introspection.
  - Headers and secrets, type prefix, debug mode.
  - Remote fields templated with `{{doc.field}}`.
  - Origin: H.
- **FED-02 (P2):** top-level remote fields and a commerce preset (Shopify, commercetools, Stripe). Origin: H.
- **FED-03 (P2):** caching of remote responses (Action Cache component) with TTL, stale-if-error and per-source rate limits. Origin: N.
- **FED-04 (P3):** remote references with a picker UI, browsing external records inside the editor. Origin: C.
- **FED-05 (P3):** cross-project references and shared content libraries. Origin: S (cross-dataset), SB.

## 13. Assets / DAM
- **AST-01 (P1):** uploads:
  - Drag and drop, paste from clipboard or URL.
  - Storage on Cloudflare R2 via the R2 component, or Convex storage for small installs.
  - Multipart uploads of large files.
  - Origin: H, PL.
- **AST-02 (P1):** metadata: dimensions, mime, size, sha256 (duplicate detection), blurhash/LQIP, dominant colors, EXIF. Localized alt text and title. Origin: S, DA.
- **AST-03 (P1):** image transforms via a URL API: resize, crop, focal point, format (AVIF/WebP), quality, DPR, blur. Uses an imgproxy or Cloudflare Images adapter, signed, with a source-size cap. Origin: H, S.
- **AST-04 (P2):** folders, tags, saved searches, usage ("where used"), and replacing the file while keeping its URL. Origin: PL, ST, H.
- **AST-05 (P2):** private and draft assets served through expiring signed URLs. Origin: C (embargoed assets).
- **AST-06 (P2):** AI alt text, auto-tagging and smart crop. Origin: ST, CS.
- **AST-07 (P3):** asset versioning (keep the original and previous files). Origin: PL (4.0).
- **AST-08 (P3):** video streaming adapter (Mux, Cloudflare Stream). Origin: DA.
- **AST-09 (P3):** shared asset library across projects. Origin: SB, S (Media Library).

## 14. Preview & visual editing
- **PRV-01 (P1):** preview URL templates per model (`https://site/{slug}?locale={locale}`), with multiple frontends. Origin: H.
- **PRV-02 (P1):** draft-mode tokens: short-lived JWTs signed by the deployment (`ctx.auth.signJwt`), and shareable preview links that expire. Origin: N.
- **PRV-03 (P1):** side-by-side live preview with device sizes. Draft edits stream into the preview instantly over Convex subscriptions. Origin: H, DA, N.
- **PRV-04 (P2):** click-to-edit visual editing:
  - Stega-encoded content source maps, compatible with Vercel Content Link.
  - An overlay script `@tessera-cms/visual-editing` and a postMessage bridge.
  - Bidirectional navigation: clicking in the preview focuses the field; focusing a field scrolls the preview.
  - Origin: S, DA, H.
- **PRV-05 (P2):** in-preview block operations: add, reorder or remove components on the page. Origin: SB, C (Studio).
- **PRV-06 (P3):** historical preview: preview any version or release before it goes live. Origin: SB.

## 15. AI & agents
All AI features use the user's own provider key via the Convex Agent component. Usage is budgeted per project, and every write is reviewable.
- **AI-01 (P1):** Model Copilot (see MOD-11). Its tools are:
  - `getSchema`, `proposeChangeset`, `explainChangeset`;
  - `generateSampleEntries`;
  - `inferSchemaFromSample` (JSON, CSV, URL);
  - `importFromExport` (Contentful, Sanity, Hygraph, Strapi).
  Its output is always a draft changeset. Origin: ST (AI modeling), N (changeset-native, multi-source import).
- **AI-02 (P1):** AI Assist on fields: generate, rewrite, shorten, expand, fix grammar, SEO title and description, alt text. Per-field instructions. Origin: H, S, C.
- **AI-03 (P2):** content agents: Translator (with glossary), SEO & GEO expert, Summarizer, Tagger, Link checker, Content health (decay, broken links, missing alt text).
  - They run manually, in bulk (up to 500 entries), on a schedule, or as workflow steps.
  - Every run ends in a **field-level diff review** (approve or revert per field), and writes are attributed to the agent and the user who triggered it.
  - Origin: H, SB, K, C.
- **AI-04 (P1):** MCP server (`/mcp`):
  - OAuth consent with access levels (read, edit content, manage schema).
  - Tools for schema, content, changesets, releases and assets.
  - Agents act under the same permission system as people, and every action goes to the audit log.
  - Origin: H, DA, PR, D, ST.
- **AI-05 (P2):** guardrails: Brand Kit enforcement; AI output validated against field validations before saving; agents can't delete or publish without approval; drafts land in a release. Origin: H, PR, CS.
- **AI-06 (P2):** semantic search and RAG over content via the Convex RAG component, exposed as the `_similar` API filter and a "related content" field helper. Origin: SB (Strata), S (Context).
- **AI-07 (P3):** Agent Builder: custom agents defined in natural language with tool allowlists, scheduled or event-triggered. Origin: CS, SB, K.
- **AI-08 (P2):** AI usage budgets and rate limits per project, user and agent; usage dashboard. Origin: H, SB.
- **AI-09 (P3):** Agent Skills package (`tessera skills`) for coding agents (Claude Code, Cursor, Codex) to scaffold frontends against a project. Origin: PR, PL, E.
- **AI-10 (P1):** Studio agent bridge. Every Studio control is a ui-sdk component, so an agent can work with the open screen through `@ui-sdk/solid/agent` (`snapshot`, `act`, `query`). The Copilot can read and fill entry forms and schema dialogs, and browser agents can do the same via WebMCP.
  - Changes arrive with `source: "agent"` and go through ui-sdk permission prompts.
  - They can be undone from the change history.
  - The model runs server-side in the Convex Agent component, and the tool calls execute in the browser.
  - Origin: N.

## 16. Search
- **SRCH-01 (P0):** full-text search per model, stage and locale via the Convex search index (prefix/typeahead). Origin: N.
- **SRCH-02 (P1):** global Studio search across models (CmdK). Origin: H.
- **SRCH-03 (P2):** external search adapters (Meilisearch, Typesense, Algolia) fed by the CDC feed, for typo tolerance, facets and CJK. Origin: N.
- **SRCH-04 (P3):** a site-search API for frontends, with facets, highlighting and synonyms. Origin: DA.

## 17. Extensibility
- **EXT-01 (P2):** App Framework. Apps can attach to these locations:
  - field, field list/table renderer;
  - sidebar panel, full page, dashboard widget;
  - entry action, bulk action.
  Apps also have install/config flows and scoped app tokens. Origin: H, C.
- **EXT-02 (P2):** App SDK (`@tessera-cms/app-sdk`). The core is framework-agnostic: apps run in sandboxed iframes and talk to the Studio over postMessage, so the Studio being Solid doesn't constrain app authors. Bindings for React and Solid:
  - form and field state subscriptions;
  - dialogs, toasts, asset picker, entry picker.
  Origin: H.
- **EXT-03 (P2):** webhooks:
  - Filtered by model, stage, action (create, update, delete, publish, unpublish, transition) and source (token, member, public).
  - Payload templates and transformations.
  - HMAC-SHA256 signing with a timestamp.
  - Exponential retries via Workpool, a delivery log with redeliver, static egress documented.
  - Origin: H, C.
  - Webhooks are P1 for the basic version, P2 for templates and transformations.
- **EXT-04 (P3):** Automations: a visual builder of trigger → conditions → actions.
  - Triggers: content event, schedule, manual, inbound webhook.
  - Actions: update entry, publish, HTTP request, email, AI action, workflow transition.
  - Origin: C, D, SB.
- **EXT-05 (P3):** sandboxed server-side functions with capability manifests (`read:content`, `network:hostname`), run in an isolated runtime. Origin: E, S (Functions).
- **EXT-06 (P3):** app marketplace: a registry index in a GitHub repo, installable from the Studio. Origin: H, C, D.
- **EXT-07 (P2):** custom Studio theming and white-labeling (logo, colors). Origin: DA, S.

## 18. Environments, migrations & schema-as-code
- **ENV-01 (P2):** environments: clone schema and content from any environment (a background Workflow job copies in batches) and get a per-environment endpoint. Origin: H, C, DA.
- **ENV-02 (P2):** promotion via **atomic alias swap**: the `master`/`production` alias points to an environment id, and switching it rolls back instantly. Origin: C, DA, N (better than Hygraph's rename).
- **ENV-03 (P2):** schema diff between environments, output as a changeset. Origin: DA (auto-generated migrations), N.
- **ENV-04 (P1):** schema-as-code: `tessera.config.ts` with `defineModel`/`defineField`. CLI commands:
  - `pull` writes the TS config from the project, giving two-way sync with the UI.
  - `plan` shows the diff as ops.
  - `apply` refuses stale plans and asks for confirmation before destructive ops.
  - The same config can be applied to several projects.
  Origin: H (CLI beta), PL, S.
- **ENV-05 (P2):** code-as-config beyond schema: locales, stages, roles, webhooks, workflows and preview URLs. Hygraph's CLI covers only schema. Origin: N.
- **ENV-06 (P2):** content migration scripts: a TypeScript SDK for transforming content in batches, with dry run. Origin: C, DA.
- **ENV-07 (P2):** GitHub Action for `tessera plan` on PRs and `apply` on merge. Origin: N.
- **ENV-08 (P1):** import/export of a whole project or environment (JSONL + assets), plus importers from Contentful, Sanity, Hygraph, Strapi, Payload and WordPress (WXR). Origin: ST, E, N.

## 19. Personalization & experimentation
- **PERS-01 (P2):** variants and segments: variant-enabled fields, up to 30 variants per entry (configurable), segments as a system model, `variants(segments:)` in the API. Variants are published separately. Origin: H.
- **PERS-02 (P3):** A/B experiments: traffic split, assignment returned by the API, event ingestion endpoint, results with significance. Origin: SB, C, B.
- **PERS-03 (P3):** rule-based delivery (geo, date, device) via API arguments. Origin: K.

## 20. Operations, self-hosting & observability
- **OPS-01 (P1):** Docker Compose self-host: the Convex open-source backend (SQLite or Postgres) plus the Studio. Also one-command deploy to Convex Cloud with Vercel, Netlify or Cloudflare for the Studio. Origin: PL, D, N.
- **OPS-02 (P1):** backups and restore via Convex snapshot export/import, scheduled backups documented. Origin: H.
- **OPS-03 (P2):** usage dashboard: API calls by token, model and day; storage and bandwidth. Origin: H, C.
- **OPS-04 (P2):** log streaming and OpenTelemetry via Convex log streams; health page. Origin: C.
- **OPS-05 (P2):** data warehouse export via Convex streaming export (Fivetran, Airbyte, S3/Iceberg). Origin: N.

## 21. Projects & organization
- **ORG-01 (P0):** one install hosts many projects. Instance roles: owner, admin, member. Origin: H.
- **ORG-02 (P1):** project settings: name, logo, members, roles, tokens, locales, stages. Origin: H.
- **ORG-03 (P2):** clone project, project templates, schema import across projects. Origin: H.
- **ORG-04 (P3):** multi-tenant cloud mode: a control-plane deployment plus dedicated per-tenant deployments provisioned through the Convex Management API. Origin: W, N.

## 22. Developer experience
- **DX-01 (P1):** framework starters: TanStack Start (first), Next.js, Astro, SvelteKit, Nuxt. Origin: H, PR.
- **DX-02 (P1):** `@tessera-cms/client` SDK: typed GraphQL client, live subscriptions, rich-text renderers (React, Solid, HTML, Markdown). Origin: H, S.
- **DX-03 (P1):** API playground (GraphiQL) in the Studio, with token picker and saved queries. Origin: H.
- **DX-04 (P2):** webhook signature verify helper and local webhook tunnel (`tessera listen`). Origin: H, N.
- **DX-05 (P1):** documentation site, `llms.txt`, examples. Origin: C.

## 23. Limits: Tessera vs Hygraph
| Limit | Hygraph (Hobby / Growth / Enterprise) | Tessera |
|---|---|---|
| Locales | 2 / 3 / 80, $150/month each extra | Unlimited |
| Models / components | 20 / 40 / 500; 10 / 20 / 150 | Unlimited |
| Fields per model | — | 500, of which 64 filterable |
| Content stages | 2 / 2 / 5 | Unlimited |
| Environments | 1 / 2 / 10 | Unlimited |
| Version retention | 0 / 14 / 365 days | Unlimited (configurable) |
| Webhooks / API tokens | 5–100 / 3–30 | Unlimited |
| Custom roles, SSO, audit log, scheduling, workflows, variants | Enterprise only | Included |
| Release size | 50 items | Atomic up to about 500 entries; larger in batches |
| Page size | default 10, max 100 | default 25, max 100 (P0); max 1,000 subject to the complexity budget (P2) |
| Per-locale entry size | — | about 900 KB per entry per locale (Convex 1 MiB document limit) |
~~~~

## Content: docs/ARCHITECTURE.md
Write the fenced block below to `docs/ARCHITECTURE.md` verbatim, without the outer `~~~~` fence lines.

~~~~markdown
# Tessera Architecture

## System overview
```mermaid
flowchart LR
  Studio[Studio - TanStack Start + Solid + ui-sdk] -- WebSocket queries/mutations --> Convex[(Convex deployment)]
  Frontends[Customer frontends] -- GraphQL / REST GET --> Edge[Optional edge cache Worker]
  Edge --> HTTP[Convex HTTP actions: /graphql /api/rest /mcp]
  Frontends -- live SDK WebSocket --> Convex
  HTTP -- one internalQuery per request --> Convex
  Convex -- Workpool / Workflow / scheduler --> Jobs[Webhooks, CDN purge, search sync, AI agents]
  Convex -- R2 component --> R2[(Object storage)]
  R2 --> Img[imgproxy / Cloudflare Images]
```

## Repository layout
pnpm workspaces with a version catalog, so the whole tree uses one Solid 2 version. Turborepo runs `dev`, `build`, `typecheck`, `test` and `codegen` across packages.
```
apps/studio/            TanStack Start editor app (Solid 2, Router, Query, Form, Table, Tailwind v4)
packages/core/          Pure TS: schema validators (convex/values), changeset ops, applyOps, diffSchemas, entry validation, indexing
packages/backend/       Convex functions and schema (convex/)
packages/convex-solid/  Convex ↔ TanStack Solid Query adapter, paginated queries, Convex Auth for Solid
packages/ui/            Tessera component kit: styled wrappers over ui-sdk (@ui-sdk/solid) behaviors
docs/                   Product and architecture docs
```
Planned packages:
- `packages/client` (SDK)
- `packages/cli` (schema-as-code)
- `packages/edge` (cache Worker)
- `packages/app-sdk`
- `packages/visual-editing`

## Why a fixed generic schema
Convex indexes and validators are declared in `schema.ts` and change only through a code deploy. There are at most 32 indexes per table. So user-defined content models are **data**, not Convex tables:
- `models`, `enumerations`: schema definitions with stable ids (`mdl_…`, `fld_…`). Stable ids make apiId renames free and keep snapshots portable across environments.
- `entries`: identity and metadata of a content item.
- `entryDocuments`: content storage. There is one document per (entry, stage, locale). The locale `"*"` holds the non-localized fields. Values are keyed by field id, which keeps each document under the 1 MiB limit even with many locales. An entry exists in a stage when its `"*"` document exists there.
- `entryVersions`: one immutable snapshot per published document, per revision.
- `fieldIndex`: one row per (document, filterable field, value). A single index, `[environmentId, modelId, stage, locale, fieldId, value]`, serves equality and range filtering and sorting on any user field. List fields produce one row per element, which works around Convex's lack of array indexes. Rows are maintained transactionally by `lib/entryStore.ts`.
- `entryReferences`: an edge table for references, in both directions. It backs reverse lookups, `_some`/`_every`/`_none` filters and "where used".
- `auditLog`: every privileged action.

**Rule:** every content write goes through `lib/entryStore.ts`. Side effects (indexing, references, audit, and later webhooks and CDN purges) are performed or enqueued **explicitly** there. convex-helpers triggers are deliberately not used, because they don't fire for imports or dashboard edits.

## Schema changesets
```mermaid
stateDiagram-v2
  [*] --> draft: propose(ops) - dry-run validated
  draft --> applied: apply - schemaVersion matches, destructive confirmed
  draft --> discarded: discard
  draft --> draft: STALE_CHANGESET - rebase by re-diffing
  applied --> [*]
```
- The UI builder, the CLI (`tessera.config.ts` → `diffSchemas`) and the Model Copilot agent all produce `SchemaOp[]`. `applyOps` in `@tessera-cms/core` is the single source of schema invariants.
- Destructive ops (delete model/field/enumeration or enum value, toggling `localized`, list→single) need `confirmDestructive`. Their data clean-up runs as self-rescheduling batched internal mutations of 200 documents each (`maintenance.ts`).

## Query engine (P1/P2)
- The planner picks one **driver** predicate served by an index:
  1. Equality on a unique field.
  2. Otherwise equality on the most selective filterable field.
  3. Otherwise the `orderBy` field's range.
  4. Otherwise `by_list` (updatedAt).
- The remaining predicates are verified by loading documents, bounded by `maximumRowsRead`. A page may come back short with `hasNextPage: true`.
- `OR` uses convex-helpers `mergedStream`. Reference filters go through `entryReferences`.
- Totals and offset (`skip`) pagination use the Aggregate component with the namespace `${environmentId}:${modelId}:${stage}:${locale}`.
- A query that no index can serve is rejected with `QUERY_NOT_INDEXED`, naming the field to mark as filterable. This is never a silent full scan.
- Per-request complexity budget, derived from Convex per-transaction limits:
  - at most 16 MiB read;
  - at most 32,000 documents scanned;
  - at most 4,096 index ranges;
  - at most 1 s of user code.

## Public APIs
- **GraphQL:** a Convex HTTP action parses the request. The whole operation then executes inside **one** `internalQuery` using graphql-js, so it reads one consistent snapshot. Prior art: `sshader/graphql-convex`.
  - The GraphQL schema is built from the environment snapshot and cached in module memory, keyed by `(environmentId, schemaVersion)`.
  - Mutations execute inside one `internalMutation`.
- **REST:** the same engine as GraphQL, behind Hono routes in `convex/http.ts`. An OpenAPI spec is generated from the snapshot.
- **Live SDK:** public Convex queries (`content.query`) that take a token argument. Clients subscribe over WebSocket and get pushed updates on publish.
- **Auth for APIs:** API tokens are stored as SHA-256 hashes with prefix lookup. Draft/preview tokens are short-lived JWTs signed by the deployment (`ctx.auth.signJwt`, JWKS at `/.well-known/jwks.json`).
- **Caching:**
  - Published GET responses carry `Cache-Control: public, s-maxage=…, stale-while-revalidate=…`, an `ETag`, and `Surrogate-Key: p:{project} m:{model} e:{entry}`.
  - Preview and draft responses carry `private, no-store`.
  - The optional Cloudflare Worker (`packages/edge`) caches responses and is purged by a Workpool job on publish.

## Publishing, scheduling, releases
- Publish copies DRAFT documents to the target stage, reindexes them, records versions and writes the audit log, all in one mutation.
- Scheduled actions use `ctx.scheduler.runAt`, committed atomically with the scheduling mutation.
- Releases execute in one mutation while their estimated write count stays within the transaction budget (≤16,000 writes, ≤16 MiB, roughly 500 entries). Bigger releases require `allowBatched: true` and run as a Workflow (non-atomic, with a progress and failure report).

## Background work
- Webhooks, CDN purges, search sync and AI agent runs go through the Workpool component: retries, backoff, `onComplete` status recording.
- Long processes (environment clone, imports, big releases) use the Workflow component.
- Recurring user-defined jobs use the Crons component.
- Per-token limits use the Rate Limiter component.

## Assets
- Originals are stored in R2 through the R2 component, which provides signed, expiring URLs for private and draft assets. Convex file storage is allowed for small self-hosted installs.
- Metadata (dimensions, blurhash, EXIF, sha256) is computed in a Node action using sharp.
- Transforms are served by imgproxy or Cloudflare Images behind signed URLs.

## Collaboration
- Presence uses the Presence component.
- Rich-text co-editing uses the ProseMirror Sync component (OT, Tiptap). Snapshots are copied into `entryDocuments` on save and publish.
- Structured fields use per-field patch mutations with optimistic updates. OCC serializability resolves races.

## AI
- The Convex Agent component (AI SDK v7) uses the user's provider key, configured through env vars. Threads and messages live in component tables.
- Tools are Convex functions that run with the requesting user's permissions.
- Agents never write content directly. They create draft changesets (schema) or suggestion records (content), which a human approves field by field.
- **Studio agent bridge (AI-10):** the Studio creates one `createAgent()` bridge from `@ui-sdk/solid/agent`. Its `agentTools` (`snapshot`, `act`, `query`) are registered as client-executed tools on the Convex Agent thread: the model runs on the server and the calls run in the page. They are also registered with WebMCP for browser agents. Agent edits go through ui-sdk permission and undo hooks, and are saved through the same mutations and `requirePermission` checks as a person's edits.

## Auth & access control
- Users authenticate with Convex Auth. `lib/auth.ts#requireUserId` is the only reader of identity.
- Authorization: `lib/access.ts#requirePermission(ctx, projectId, permission)` runs in every public function.
  - Instance roles: owner, admin, member.
  - Project roles: 6 system roles plus custom roles holding permission strings.
  - Content conditions and field-level rules are added in P2.

## Tenancy & deployment
- **Self-hosted:** one Convex deployment (cloud, or the open-source backend on SQLite or Postgres) holds one organization with many projects. Every row is scoped by `projectId` and `environmentId`.
- **Future cloud:** a control-plane deployment for accounts and routing. Small tenants share deployments; large tenants get a dedicated deployment provisioned through the Convex Management API, running the same code and schema.

## Convex limits → product limits
| Convex limit | Tessera consequence |
|---|---|
| 1 MiB document | ≤ ~900 KB per entry per locale; `DOCUMENT_TOO_LARGE` |
| 32 indexes/table, deploy-time only | Generic `fieldIndex` table; ≤64 filterable fields per model |
| 32k docs scanned, 16 MiB read, 1 s per transaction | Query planner + complexity budget; `QUERY_NOT_INDEXED` |
| 16k docs / 16 MiB written per transaction | Atomic releases ≈500 entries; batched maintenance (200/run) |
| No array indexes | One `fieldIndex` row per list element; `entryReferences` edges |
| Text search: 1 field, eq filters, Latin tokenizer | `searchText` concat per document; external search adapters for CJK, facets and typos |
| Vector search only from actions | Semantic search via actions + RAG component |
| HTTP actions not cached | Cache headers + optional edge Worker |
| File URLs permanent | R2 signed URLs for private assets |
~~~~

## Content: docs/ROADMAP.md
Write the fenced block below to `docs/ROADMAP.md` verbatim, without the outer `~~~~` fence lines.

~~~~markdown
# Tessera Roadmap

Feature IDs refer to [FEATURES.md](./FEATURES.md).

## P0 — Core scaffold (done)
**Includes:**
- Monorepo (pnpm workspaces + catalog, Turborepo): `@tessera-cms/core`, `@tessera-cms/backend`, `@tessera-cms/convex-solid`, `@tessera-cms/ui`, `@tessera-cms/studio`.
- Projects, system roles, environment `main`, locales with fallbacks, DRAFT/PUBLISHED.
- Changeset engine (propose/apply/discard, stale and destructive protection, batched maintenance).
- Entries: create, update, get, list (with indexed filter), publish, unpublish, remove, versions, search.
- Audit log.
- Studio (TanStack Start + Solid, ui-sdk components): sign-in, projects, schema builder (basic), entry list and editor (basic widgets).

**Exit criteria:** `pnpm typecheck && pnpm test` green; manual flow (sign up → model → entry → publish) works.

## P1 — MVP: usable headless CMS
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
   - `@tessera-cms/client`, GraphiQL playground, TanStack Start starter, docs site (DX-01..03, DX-05).

**Exit criteria:** a TanStack Start starter site reads published content via GraphQL, and the preview updates live while editing in the Studio.

## P2 — Hygraph parity (and past it)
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
~~~~

## Content: docs/COMPETITIVE-RESEARCH.md
Write the fenced block below to `docs/COMPETITIVE-RESEARCH.md` verbatim, without the outer `~~~~` fence lines.

~~~~markdown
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
~~~~
