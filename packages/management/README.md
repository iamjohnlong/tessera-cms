# @tessera-cms/management

A typed client for [Tessera](https://github.com/iamjohnlong/tessera-cms)'s Management API: the schema and its changesets, settings (locales, stages, custom roles, webhooks, workflows, preview URLs), API tokens and their IP allowlists, environments and aliases, and releases. It has no runtime dependencies and only needs `fetch`, so it runs in Node 22+, Deno, Bun, browsers and workers, from scripts and CI. The `tessera` CLI is built on it.

## Install

Install from Tessera's GitHub repository at a version tag, with `convex` beside it:

```sh
pnpm add git+ssh://git@github.com/iamjohnlong/tessera-cms.git#management-v0.1.0 convex
bun add git+ssh://git@github.com/iamjohnlong/tessera-cms.git#management-v0.1.0 convex
```

If the repository is public, `pnpm add github:iamjohnlong/tessera-cms#management-v0.1.0` works too. Access to the private repository, upgrading and CI are in [Installing the packages](https://github.com/iamjohnlong/tessera-cms/blob/main/docs/INSTALLING.md).

`convex` is a peer dependency (`^1.51.1`), so the package shares your app's copy.

## Usage

Create an API token under **Settings → API tokens** with the permissions your script needs (each call's permission is listed in the [Management API docs](https://github.com/iamjohnlong/tessera-cms/blob/main/docs/MANAGEMENT-API.md)), and point the client at your deployment's HTTP actions URL (`https://<deployment>.convex.site`, or `http://127.0.0.1:3211` for a local Tessera started with `pnpm dev`):

```ts
import { ApiError, ManagementClient } from "@tessera-cms/management";

const tessera = new ManagementClient({
  url: process.env.TESSERA_URL!,
  token: process.env.TESSERA_TOKEN!,
});

// The schema, at its version.
const { schemaVersion, snapshot } = await tessera.schema.get();
console.log(snapshot.models.map((model) => model.apiId));

// A short-lived token for a preview deploy, usable only from the CI runner's network.
const { token, apiToken } = await tessera.tokens.create({
  name: "Preview #42",
  permissions: ["content:read"],
  stages: ["DRAFT", "PUBLISHED"],
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  ipAllowlist: ["203.0.113.0/24", "2001:db8::/32"],
});
// … use `token` …
await tessera.tokens.revoke(apiToken.id);

// Schema changes go through changesets.
try {
  await tessera.schema.apply({
    baseSchemaVersion: schemaVersion,
    ops,
    title: "Add rating",
    confirmDestructive: false,
  });
} catch (error) {
  if (error instanceof ApiError && error.code === "STALE_CHANGESET") {
    // Someone changed the schema since `get`: read it again and re-plan.
  }
  throw error;
}
```

| Namespace                    | Methods                                                                 |
| ---------------------------- | ----------------------------------------------------------------------- |
| `viewer()`                   | The token, its project and environment                                  |
| `schema`                     | `get`, `apply`, `diff`, `proposeDiff`, `contentSdl`, `managementSdl`    |
| `changesets`                 | `list`, `propose`, `apply`, `discard`                                   |
| `settings`                   | `get` (with a hash per section), `apply` (changes against those hashes) |
| `tokens`                     | `list`, `create`, `revoke`, `setIpAllowlist`                            |
| `environments`               | `list`, `clone`, `cloneStatus`, `promote`, `rollback`                   |
| `releases`                   | `list`, `schedules`, `run`                                              |
| `graphql(query, variables?)` | Any operation on the GraphQL Management API; returns `data`             |

Every method is also exported as a function taking the remote first (`fetchSchema(remote)`, `createToken(remote, token)`, `call(remote, path, init)` for any other management path). Pass `fetch` in the remote to use your own (a proxy, a test double).

## Rate limits

A call refused with 429 (the token's Management or Content API rate limit) is retried after the wait its `Retry-After` asks for (seconds or an HTTP date; 1, 2, 4… s without one), up to 3 times and for waits up to 60 s; a longer wait is thrown at once. Every method is retried, POSTs included: Tessera's rate limiters run before the route does anything, so a refused call changed nothing. Tune it with `retry: { retries, maxWaitMs }` in the remote, or turn it off with `retry: false`.

## Errors

A refused call throws an `ApiError` with the HTTP `status`, the API's `code` (`UNAUTHENTICATED`, `FORBIDDEN`, `IP_NOT_ALLOWED`, `NOT_FOUND`, `CONFLICT`, `STALE_CHANGESET`, `CONFIRMATION_REQUIRED`, `VALIDATION_FAILED`, `INVALID_SCHEMA`, …), its `message` and any `details`. `graphql()` throws the first GraphQL error the same way.

## Documentation

https://github.com/iamjohnlong/tessera-cms/tree/main/docs

## License

MIT
