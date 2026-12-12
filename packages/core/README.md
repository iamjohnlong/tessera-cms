# @tessera-cms/core

The schema model of [Tessera](https://github.com/iamjohnlong/tessera-cms), the open-source headless CMS on Convex: schema validators and changeset operations (`applyOps`, `diffSchemas`), entry validation, rich text rendering (HTML, Markdown, plain text) and webhook signature checks. Tessera's clients, CLI and backend share it; most projects use it through [`@tessera-cms/client`](https://www.npmjs.com/package/@tessera-cms/client) or [`@tessera-cms/cli`](https://www.npmjs.com/package/@tessera-cms/cli).

## Install

```sh
npm install @tessera-cms/core convex
```

`convex` is a peer dependency (`^1.51.1`), so the package shares your app's copy.

## Usage

```ts
import { applyOps, diffSchemas, type SchemaSnapshot } from "@tessera-cms/core";

const empty: SchemaSnapshot = { models: [], enumerations: [] };
// The ops that turn one schema into another; applying them gives `next` back.
const ops = diffSchemas(empty, next);
const result = applyOps(empty, ops); // throws a SchemaError listing every issue
```

## Documentation

https://github.com/iamjohnlong/tessera-cms/tree/main/docs

## License

MIT
