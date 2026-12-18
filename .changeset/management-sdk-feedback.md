---
"@zelto/management": minor
"@zelto/client": minor
"@zelto/cli": minor
"@zelto/app-sdk": patch
"@zelto/visual-editing": patch
---

Feedback from the first scripted use of the Management SDK:

- `@zelto/management`: a `content` namespace (`get`, `list`, `create`, `update`, `upsert`, `publish`, `unpublish`, `delete`) over the REST Content API; `schema.plan(config)` and `schema.applyConfig(config, options)`, which take `defineModel`-style models, fill ids and defaults, and never delete what the config leaves out; exports `SchemaOp`, `SchemaSnapshot`, the model and field types, the `define*` helpers and `newId`.
- `@zelto/client`: `createHttpClient` sends mutations as `POST`.
- `@zelto/cli`: `typegen.stage: "PUBLISHED"` (`--stage PUBLISHED`) emits required fields as non-null for sites that read published content.
- REST publish answers `unchanged: true` when the stage already held the draft's content, and makes no new revision then.
- The packages accept any Node.js from 22.12 on.
