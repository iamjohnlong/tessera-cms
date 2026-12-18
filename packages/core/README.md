# @zelto/core

The schema model of [Zelto](https://github.com/iamjohnlong/zelto), the open-source headless CMS on Convex: schema validators and changeset operations (`applyOps`, `diffSchemas`), entry validation, rich text rendering (HTML, Markdown, plain text) and webhook signature checks. Zelto's backend and Studio use it from source.

## Not installable

This package is internal to the repository. `@zelto/client`, `@zelto/management` and `@zelto/cli` bundle the parts they use, types included, so projects get it through them ([installing the packages](https://github.com/iamjohnlong/zelto/blob/main/docs/INSTALLING.md)).

## Usage

```ts
import { applyOps, diffSchemas, type SchemaSnapshot } from "@zelto/core";

const empty: SchemaSnapshot = { models: [], enumerations: [] };
// The ops that turn one schema into another; applying them gives `next` back.
const ops = diffSchemas(empty, next);
const result = applyOps(empty, ops); // throws a SchemaError listing every issue
```

## Documentation

https://github.com/iamjohnlong/zelto/tree/main/docs

## License

MIT
