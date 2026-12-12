# @tessera-cms/cli

The `tessera` command for [Tessera](https://github.com/iamjohnlong/tessera-cms): the schema and settings as code (`tessera.config.ts` with `pull`, `plan` and `apply`), content migrations, environments and aliases, import and export (including other CMSs' exports), schema lint, a local webhook forwarder, translation files and TypeScript types (`typegen`).

## Install

```sh
npm install --save-dev @tessera-cms/cli convex
npx tessera --help
```

`convex` is a peer dependency (`^1.51.1`), so the CLI uses your project's copy.

## Usage

```ts
// tessera.config.ts
import { defineConfig } from "@tessera-cms/cli";

export default defineConfig({
  enumerations: [{ apiId: "Category", values: ["News", "Guides"] }],
  models: [
    {
      apiId: "Post",
      titleField: "title",
      fields: [
        { apiId: "title", type: "string", required: true, localized: true },
        { apiId: "slug", type: "slug", unique: true, slugSource: "title" },
      ],
    },
  ],
});
```

```sh
export TESSERA_URL=https://happy-otter-123.convex.site TESSERA_TOKEN=...
npx tessera plan    # the changes, as ops
npx tessera apply   # refuses a stale plan; asks before deleting content
```

## Documentation

https://github.com/iamjohnlong/tessera-cms/tree/main/docs

## License

MIT
