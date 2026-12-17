# @tessera-cms/client

The client for [Tessera](https://github.com/iamjohnlong/tessera-cms)'s Content API: GraphQL over HTTP or live over Convex (results update when content is published), a REST client, typed documents from `tessera typegen`, webhook signature checks, and rich text rendering to HTML, Markdown and plain text, with React (`@tessera-cms/client/react`), Solid (`@tessera-cms/client/solid`) and Vue (`@tessera-cms/client/vue`) components.

## Install

Install from Tessera's GitHub repository at a version tag, with `convex` beside it:

```sh
pnpm add git+ssh://git@github.com/iamjohnlong/tessera-cms.git#client-v0.1.0 convex
bun add git+ssh://git@github.com/iamjohnlong/tessera-cms.git#client-v0.1.0 convex
```

If the repository is public, `pnpm add github:iamjohnlong/tessera-cms#client-v0.1.0` works too. Access to the private repository, upgrading and CI are in [Installing the packages](https://github.com/iamjohnlong/tessera-cms/blob/main/docs/INSTALLING.md).

`convex` is a peer dependency (`^1.51.1`), so the client shares your app's copy. React, Solid and Vue are optional peer dependencies: install the one whose entry point you import.

## Usage

```ts
import { createClient, richTextToHtml } from "@tessera-cms/client";

const tessera = createClient({ url: "https://happy-otter-123.convex.cloud", token });

const { posts } = await tessera.request<{ posts: { title: string }[] }>(
  "query ($locales: [Locale!]) { posts(first: 5, locales: $locales) { title } }",
  { locales: ["de", "en"] },
);

// Live: called again whenever the result changes.
const subscription = tessera.subscribe("{ posts { title } }", undefined, (data) => render(data));
subscription.unsubscribe();
```

## Writing content

`createHttpClient` sends mutations: pass a mutation document to `request` and it goes as a `POST` (queries go as cacheable `GET`s). The token needs the write permissions for what the mutation does, and draft read. The live client (`createClient`) only reads.

```ts
import { createHttpClient } from "@tessera-cms/client";

const tessera = createHttpClient({ url: "https://happy-otter-123.convex.site", token });

await tessera.request(
  "mutation ($title: String!) { createPost(data: { title: $title }) { id } }",
  { title: "Hello" },
);
```

Scripts that manage content can also use the `content` namespace of [`@tessera-cms/management`](../management/README.md#content), over REST.

## Documentation

https://github.com/iamjohnlong/tessera-cms/tree/main/docs

## License

MIT
