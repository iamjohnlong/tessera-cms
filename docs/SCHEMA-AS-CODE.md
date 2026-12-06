# Schema as code

`@tessera/cli` keeps an environment's schema in `tessera.config.ts`, next to your code. The Studio's schema builder and the config produce the same thing, a schema changeset, so you can switch between them: pull what the Studio changed, edit, plan, apply.

## Setup

1. In the Studio, under **Settings → API tokens**, create a token for the environment. Give it **Change the schema (for the CLI)** to apply; reading the schema needs no write permission.
2. Point the CLI at the deployment's HTTP actions URL (the same one the Content API uses) and the token:

```sh
export TESSERA_URL=https://your-deployment.convex.site
export TESSERA_TOKEN=tsr_…
```

`--url` and `--token` override the variables; `--config <path>` picks another file than `tessera.config.ts`.

## Commands

| Command         | Does                                                                                                                                                                                          |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tessera pull`  | Writes the environment's schema to the config file. Refuses to overwrite an existing file without `--force`.                                                                                  |
| `tessera plan`  | Lists what `apply` would change: `+` adds, `~` changes, `-` deletes. Says so when nothing would.                                                                                              |
| `tessera apply` | Makes the environment's schema match the config. Changes that delete or move content need confirmation: type the environment's name, or pass `--yes` (needed where nobody can type, like CI). |

`apply` sends the plan with the schema version it was made against; if someone changed the schema in the meantime, it's refused and you plan again. Every apply is recorded as a changeset from code, made by the token, in the audit log.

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
