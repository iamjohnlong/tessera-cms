# Schema and settings as code

`@tessera/cli` keeps an environment's schema, and its settings (locales, stages, custom roles, webhooks, workflows and preview URLs), in `tessera.config.ts`, next to your code. The Studio and the config produce the same changes, so you can switch between them: pull what the Studio changed, edit, plan, apply.

## Setup

1. In the Studio, under **Settings → API tokens**, create a token for the environment. Give it **Change the schema (for the CLI)** to apply schema changes, **Change settings (for the CLI)** to apply settings, and **Edit custom roles (for the CLI)** to apply roles. Reading the schema needs no write permission; reading settings needs settings:read (which settings:write includes).
2. Point the CLI at the deployment's HTTP actions URL (the same one the Content API uses) and the token:

```sh
export TESSERA_URL=https://your-deployment.convex.site
export TESSERA_TOKEN=tsr_…
```

`--url` and `--token` override the variables; `--config <path>` picks another file than `tessera.config.ts`.

## Commands

| Command         | Does                                                                                                                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tessera pull`  | Writes the environment's schema and settings to the config file (settings only when the token can read them). Refuses to overwrite an existing file without `--force`.               |
| `tessera plan`  | Lists what `apply` would change, schema first, then settings: `+` adds, `~` changes, `-` deletes. Says so when nothing would.                                                        |
| `tessera apply` | Makes the environment match the config. Changes that delete or move content need confirmation: type the environment's name, or pass `--yes` (needed where nobody can type, like CI). |

`apply` sends each plan with what it was made against: the schema version, and a hash of every settings section it changes. If someone changed them in the meantime, it's refused and you plan again. Schema changes are recorded as a changeset from code; settings changes run through the same checks as the Studio's, all or nothing, and every change is in the audit log as made by the token.

## The config

```ts
import { defineConfig } from "@tessera/cli";

export default defineConfig({
  enumerations: [{ apiId: "Category", values: ["News", "Guides"] }],
  models: [
    {
      apiId: "Post",
      titleField: "title",
      fields: [
        { apiId: "title", type: "string", required: true, localized: true },
        { apiId: "slug", type: "slug", unique: true, slugSource: "title" },
        { apiId: "category", type: "enum", enumeration: "Category", filterable: true },
        { apiId: "author", type: "reference", models: ["Author"] },
      ],
    },
    { apiId: "Author", titleField: "name", fields: [{ apiId: "name", type: "string" }] },
  ],
});
```

- Models, fields and enumerations refer to each other by apiId: `models` and `components` (reference and component fields), `enumeration`, `slugSource`, `titleField`.
- Left out, flags are off, `visibility` is `readWrite`, `kind` is `model`, display names come from the apiId (`publishedOn` → "Published on") and `pluralApiId` is the English plural.
- **Ids.** `pull` writes an `id` on everything. With ids, changing an apiId in the config is a rename that keeps content. Without one, an element is matched to the live schema by apiId, and a changed apiId reads as a delete and an add. One config can describe several projects: elements without ids match each project's schema by apiId.
- A config that names something it doesn't define, or names a model, field, enumeration or value twice, is refused before anything is sent, as is a schema the changeset engine rejects.

## Field groups

Groups arrange a model's (or component's) fields in the Studio's entry editor. They are layout only: the GraphQL, REST and live APIs don't see them, and adding, changing or removing a group never touches content.

```ts
import { defineConfig, defineField, defineGroup, defineModel } from "@tessera/cli";

export default defineConfig({
  models: [
    defineModel({
      apiId: "Post",
      groups: [
        defineGroup({ apiId: "seo", displayName: "SEO", kind: "tab" }),
        defineGroup({ apiId: "details", kind: "section", collapsed: true }),
      ],
      fields: [
        defineField({ apiId: "title", type: "string" }),
        defineField({ apiId: "rating", type: "int", group: "details" }),
        defineField({ apiId: "seo", type: "component", components: ["Seo"], group: "seo" }),
      ],
    }),
  ],
});
```

- `kind: "tab"` gives the group its own tab; `kind: "section"` is a titled block that can be collapsed (`collapsed: true` starts it closed). Groups appear in the order listed.
- A field names its group by apiId with `group`. Fields without a group come first: above the sections, or in a leading **Content** tab when the model has tabs.
- Inside a component field, the component's groups always render as sections, so tabs never nest.
- Removing a group ungroups its fields; it isn't destructive, so `apply` doesn't ask for confirmation.

## Settings

Every section is optional. A section you leave out isn't managed by code: `apply` never touches it. A section you declare adds and changes what it lists, and keeps what it doesn't, unless `prune` names it.

```ts
import { defineConfig } from "@tessera/cli";

export default defineConfig({
  locales: {
    default: "en",
    locales: [
      { code: "en", displayName: "English" },
      { code: "de", displayName: "German", fallbacks: ["en"] },
    ],
  },
  stages: [
    { apiId: "DRAFT", color: "#64748b" },
    { apiId: "QA", displayName: "QA", color: "#2563eb" },
    { apiId: "PUBLISHED", color: "#16a34a" },
  ],
  roles: [
    {
      name: "Translator",
      permissions: ["content:read", "content:update"],
      contentRules: [{ actions: ["update"], models: ["Post"], locales: ["de"] }],
      fieldAccess: [{ model: "Post", field: "slug", access: "readOnly" }],
    },
  ],
  webhooks: [
    {
      name: "Deploy",
      url: "https://api.netlify.com/build_hooks/…",
      events: ["entry.publish", "entry.unpublish"],
      models: ["Post"],
      secretEnv: "DEPLOY_WEBHOOK_SECRET",
    },
  ],
  workflows: [
    {
      name: "Editorial",
      models: ["Post"],
      overrideRoles: ["owner"],
      steps: [
        { apiId: "DRAFT", color: "#64748b" },
        {
          apiId: "IN_REVIEW",
          color: "#d97706",
          roles: ["editor"],
          editable: false,
          returnTo: "DRAFT",
        },
        { apiId: "APPROVED", color: "#16a34a", roles: ["editor"], publishStages: ["PUBLISHED"] },
      ],
    },
  ],
  previewUrls: [
    { model: "Post", name: "Site", template: "https://example.com/blog/{slug}?preview={token}" },
  ],
  prune: { webhooks: true },
});
```

| Section       | Matched by                                    | Notes                                                                                                                                                                     |
| ------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `locales`     | code                                          | `displayName` defaults to the code. A locale that still has content can't be removed.                                                                                     |
| `stages`      | apiId                                         | List DRAFT and PUBLISHED to rename, recolor or place them; DRAFT stays first. Undeclared stages keep their place. Removing a stage takes its entries out of it.           |
| `roles`       | `key` (written by `pull`), else name          | Custom roles only (system roles never change); roles are project-wide. Content rules and field access name models and fields by apiId. A token can only give what it has. |
| `webhooks`    | `id` (written by `pull`), else name           | `enabled` defaults to true. Secrets never go in the config: `secretEnv` names the environment variable holding one. Without it, the server makes a secret.                |
| `workflows`   | `id` (written by `pull`), else name           | Roles are system role keys (`editor`) or custom role names; `tokens` are API token names; `returnTo` is a step's apiId. `editable` defaults to true.                      |
| `previewUrls` | `id` (written by `pull`), else model and name | Templates use the same placeholders as the Studio.                                                                                                                        |

- **`prune`** deletes what a section doesn't declare: `prune: { stages: true, webhooks: true }`. Deletions show as `-` lines and need confirmation, like destructive schema changes. System stages and system roles are never pruned.
- **Webhook secrets.** With `secretEnv`, `plan` compares the variable's value with the live secret (by hash) and `apply` sets it when it differs. When the variable isn't set, `plan` says it couldn't check, and `apply` refuses.
- A workflow can name a role the same config creates: changes run in dependency order (stages, locales, roles, webhooks, workflows, preview URLs, then deletions).
- Content migrations, and running all of this from GitHub Actions, are in [MIGRATIONS.md](./MIGRATIONS.md).
