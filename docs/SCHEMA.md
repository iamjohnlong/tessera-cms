# Schema: conditional fields, health and import

This page covers three schema tools: fields that show or are required only under a condition (MOD-14), the schema health check (MOD-17), and importing models from another project or a starter template (MOD-12). For the basics (models, fields, components, enumerations and changesets) see [ARCHITECTURE.md](./ARCHITECTURE.md#schema-changesets); for doing all of it in code see [SCHEMA-AS-CODE.md](./SCHEMA-AS-CODE.md).

## Conditional fields

A field can be **shown when** a condition on other fields holds (show `videoUrl` when `kind` is `video`), and **required when** one holds (require `endDate` when `isEvent` is on).

In the Studio, open a field (**Schema → model → field**) and use the **Conditions** section: switch on **Show when…** or **Required when…**, then build the rules. Each rule picks another field of the same model, an operator and a value:

| Operator                   | Means                                                          | Works on                                                                                           |
| -------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| is (`eq`)                  | the value equals; a list field contains it                     | text, slug, email, URL, color, date, date & time, enumeration, taxonomy, number and boolean fields |
| is not (`not`)             | the value differs; a list field doesn't contain it             | the same                                                                                           |
| is one of (`in`)           | the value is one of several; a list field contains one of them | the same                                                                                           |
| is empty (`isEmpty`)       | no value: absent, empty text or an empty list                  | every type                                                                                         |
| has a value (`isNotEmpty`) | the opposite                                                   | every type                                                                                         |

With several rules, choose whether **all** must hold or **any** one. Inside a component, rules name the component's own fields, so each block is evaluated on its own values.

How they behave:

- **In the editor**, fields appear and disappear as you type. A field whose condition reads a hidden field treats that field as empty, so hiding cascades. Required-when fields show the required mark while their condition holds.
- **Hidden fields keep their values.** Nothing is cleared when a field is hidden, saved or published, so switching back restores what was there. Hidden fields aren't validated (no required, length, pattern or range checks); only their shape is, so a stored value is always the field's type.
- **Required when** is enforced when publishing, like **Required**: a draft can be saved without the value. A field that's hidden is never required.
- **The APIs return values as stored.** Conditions are a Studio and validation concern: GraphQL, REST, the live SDK and webhooks see every field, shown or hidden. Filter or ignore hidden values in your frontend if they matter.
- Changing conditions is a schema change like any other (an `updateField` op): it shows up in plans and changesets, never touches content and isn't destructive.
- The changeset engine refuses a rule on a field that doesn't exist, a field depending on itself, conditions that depend on each other in a loop, and operators or values that don't fit the other field's type (an enumeration value must exist). Deleting a field removes the rules that read it; renaming an enumeration value updates the rules that compare with it.

## Schema health

**Schema → Schema health** (at the bottom of the schema list) lints the schema: advice about things the schema accepts but that will likely cause trouble. The sidebar shows the number of errors and warnings; the sheet lists every finding with what's wrong, how to fix it, a link to the model or enumeration, and, when there's a safe change that fixes it, **Fix**. Fix proposes that change as a draft changeset under **Proposed changes**, where you review and apply it like any other.

| Rule                                      | Severity                 | Flags                                                                                                                              | Fix                                |
| ----------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Model without a title field               | warning                  | a model with no title field, so entries show as ids                                                                                | use the first single string field  |
| Deeply nested components                  | warning                  | components nested more than 3 levels below a model                                                                                 | —                                  |
| Field likely filtered but not filterable  | note                     | a slug that isn't filterable; on models with 500+ entries, enumeration, boolean, date, date & time and taxonomy fields that aren't | make it filterable                 |
| Unique field that isn't an identifier     | warning                  | `unique` on a field that isn't a slug, email or URL and isn't named like one (`sku`, `code`, `handle`…)                            | make it not unique                 |
| Localized unique field                    | warning                  | a unique field that's also localized (unique per locale)                                                                           | —                                  |
| Unused component / enumeration / taxonomy | warning                  | a definition nothing uses                                                                                                          | delete it                          |
| Reference without a way back              | note                     | a reference to a model with nothing pointing back                                                                                  | —                                  |
| Very wide model                           | warning                  | more than 60 fields                                                                                                                | —                                  |
| Inconsistent apiId casing                 | warning                  | model and enumeration apiIds that aren't PascalCase, field apiIds that aren't camelCase, enumeration values mixing styles          | rename (API clients need updating) |
| Rich text without embeds                  | note                     | a rich text field that can't embed entries on a model that references other models                                                 | allow embedding those models       |
| Required fields without initial values    | note                     | required fields without an initial value on a model that has entries                                                               | —                                  |
| Required field editors can't fill         | error (hidden) / warning | a required (or required-when) field that's hidden, read-only or API-only in the Studio and has no initial value                    | make it editable                   |
| Condition on a field editors can't set    | warning                  | a condition reading a hidden, read-only or API-only field                                                                          | —                                  |
| Required-when on an always required field | note                     | a required-when condition on a field that's always required                                                                        | remove the condition               |
| Localized inner field ignored             | note                     | a localized component field whose components have localized fields: each locale has its own items, so those flags do nothing       | —                                  |
| Localized component without text          | note                     | a localized component field whose components hold no text: each locale keeps a copy of the same items                              | share the items (not localized)    |

The same check is available to:

- **The Copilot**, as its `lintSchema` tool: ask it what to improve, and it explains the findings and proposes fixes when you ask.
- **The CLI**: `tessera lint` lints `tessera.config.ts` (or, with `--live`, the environment with its entry counts) and exits with 1 when there are errors. See [SCHEMA-AS-CODE.md](./SCHEMA-AS-CODE.md#linting-and-importing).
- **The management API**: `GET /management/v1/schema/lint` with any token of the environment returns `{ project, environment, schemaVersion, entryCounts, findings }`.

## Importing a schema

**Schema → Import schema…** copies models, components, enumerations and taxonomies into this environment:

1. **Source**: a starter template (Blog, Docs, Marketing site, Ecommerce, Multi-brand), or another project and environment you can read.
2. **Items**: tick what you want. Whatever the picked items reference (models, components, enumerations, taxonomies) comes along and is listed as needed by them.
3. **Conflicts**: where a name is already taken here, **rename** the copy (it gets a number suffix, like `Post2`, or the apiId you type) or **merge** it into the existing element. Merging is offered when the shapes agree (same kind, and fields with the same apiId have the same type and list setting); it adds only the missing fields, or for an enumeration the missing values.
4. **Plan**: what the import will do, and any problem with it. **Propose changes** stores it as one draft changeset under **Proposed changes**; nothing changes until someone applies it.

Copies get new ids, so they're independent of their source: later changes on either side don't affect the other. References between the imported items point at the copies (or at the elements they merged into). Content isn't copied, and neither are taxonomy terms; to copy content too, use an environment clone ([ENVIRONMENTS.md](./ENVIRONMENTS.md)) or an export bundle ([IMPORT-EXPORT.md](./IMPORT-EXPORT.md)). Reading another project's schema needs read access to it; proposing needs schema:write here.

From code, `POST /management/v1/schema/import` takes `{ template | snapshot, items, resolutions?, title?, dryRun? }`: `items` are apiIds, `resolutions` maps an apiId to `{ action: "rename", apiId? }` or `{ action: "merge" }`. It answers the plan and the draft changeset's id (none with `dryRun`); the token needs schema:write unless it's a dry run. The CLI wraps it as `tessera schema import`.
