# @tessera-cms/client

The client for [Tessera](https://github.com/iamjohnlong/tessera-cms)'s Content API: GraphQL over HTTP or live over Convex (results update when content is published), a REST client, typed documents from `tessera typegen`, webhook signature checks, and rich text rendering to HTML, Markdown and plain text, with React (`@tessera-cms/client/react`), Solid (`@tessera-cms/client/solid`) and Vue (`@tessera-cms/client/vue`) components.

## Install

```sh
npm install @tessera-cms/client convex
```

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

## Documentation

https://github.com/iamjohnlong/tessera-cms/tree/main/docs

## License

MIT
