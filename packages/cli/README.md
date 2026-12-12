# @tessera-cms/cli

The `tessera` command for [Tessera](https://github.com/iamjohnlong/tessera-cms): the schema and settings as code (`tessera.config.ts` with `pull`, `plan` and `apply`), content migrations, environments and aliases, import and export (including other CMSs' exports), schema lint, a local webhook forwarder, translation files and TypeScript types (`typegen`).

## Install

Install from Tessera's GitHub repository at a version tag, with `convex` beside it:

```sh
pnpm add -D git+ssh://git@github.com/iamjohnlong/tessera-cms.git#cli-v0.1.0 convex
pnpm exec tessera --help

bun add -d git+ssh://git@github.com/iamjohnlong/tessera-cms.git#cli-v0.1.0 convex
bun x tessera --help
```

If the repository is public, `pnpm add -D github:iamjohnlong/tessera-cms#cli-v0.1.0` works too. Access to the private repository, upgrading and CI are in [Installing the packages](https://github.com/iamjohnlong/tessera-cms/blob/main/docs/INSTALLING.md). pnpm asks you to approve esbuild's build script once (`pnpm approve-builds`); the CLI uses esbuild to load `tessera.config.ts`.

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
pnpm exec tessera plan    # the changes, as ops
pnpm exec tessera apply   # refuses a stale plan; asks before deleting content
```

## Documentation

https://github.com/iamjohnlong/tessera-cms/tree/main/docs

## License

MIT
