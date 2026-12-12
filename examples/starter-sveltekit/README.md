# Tessera starter (SvelteKit)

The demo site on SvelteKit and Svelte 5: a home page built from page blocks, a blog with a
category filter, post pages with rich text, events, and any other published page by slug, in
English and German (`/en/…`, `/de/…`; German falls back to English). It shows the same content
as the [TanStack Start starter](../starter); [docs/STARTERS.md](../../docs/STARTERS.md) compares
the five.

- **Server `load` functions** read content with `createHttpClient` from `@tessera-cms/client`
  (GraphQL over HTTP, typed by `tessera typegen`); the API token never reaches the browser.
- **Live.** `Live.svelte` follows each page's query over Tessera's WebSocket and calls
  `invalidateAll()` when its result changes, so the page's `load` functions run again.
- **Rich text** is `richTextTree` from `@tessera-cms/client`, drawn by a small recursive component
  (`src/lib/components/RichText.svelte`) that takes snippets for embedded entries and components.
- **Preview** is a cookie set by `/preview`, with click-to-edit from `@tessera-cms/visual-editing`.

## Run it

1. Seed the demo content: `TESSERA_USERNAME=… TESSERA_PASSWORD=… pnpm --filter @tessera-cms/backend seed:demo`.
2. In the Studio, open **Settings → API tokens** and create a token that reads published content.
3. Copy `.env.example` to `.env.local` and fill it in.
4. `pnpm --filter @tessera-cms/example-starter-sveltekit start:dev`, then open http://localhost:3007.
   The root `pnpm dev` doesn't start the framework starters.

`build` writes a Node server to `dist/` (`@sveltejs/adapter-node`), and `start` runs it.

| Variable                  | What it is                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| `TESSERA_URL`             | The deployment's HTTP actions URL (`https://<deployment>.convex.site`)                      |
| `TESSERA_TOKEN`           | An API token that reads published content; it stays on the server                           |
| `PUBLIC_TESSERA_LIVE_URL` | Optional, for live updates: the Convex deployment URL (`https://<deployment>.convex.cloud`) |
| `PUBLIC_TESSERA_TOKEN`    | Optional, for live updates: a published-only token; it ships to the browser                 |

They're declared in `src/env.ts` and read when the server starts, not at build time.

## Preview mode

Set a model's preview URL (**Settings → Preview**) to:

```
http://localhost:3007/preview?token={token}&to=/{locale}/blog/{slug}
```

(`/{locale}/{slug}` for pages, `/{locale}/events` for events, `/{locale}` for Site settings.)
`/preview` checks the token and keeps it in an httpOnly cookie; `src/hooks.server.ts` hands it to
every `load` as `locals.preview`. Reads then use it instead of the site's token: they return drafts
with stega, so the overlay outlines content on hover and a click opens its field in the Studio.
Saved drafts show up without a reload. **Exit preview** (`/preview/exit`) returns to the published
site.

## Typed queries

`src/lib/queries.ts` is written with `graphql()` from `src/lib/tessera.gen.ts`, which
[`tessera typegen`](../../docs/TYPEGEN.md) generates from the environment's schema. Typegen reads
`.ts` files, so queries live there rather than in `.svelte` files. `load` returns typed data, and
the pages' `data` prop carries the types. The generated file is committed; regenerate it after
changing a query or the schema:

```sh
pnpm --filter @tessera-cms/example-starter-sveltekit typegen        # writes src/lib/tessera.gen.ts
pnpm --filter @tessera-cms/example-starter-sveltekit typegen:check  # exits with 1 when it's out of date
```

## Deploying

Any Node host (`node dist`), or swap the adapter in `vite.config.ts` for Vercel, Netlify or
Cloudflare. The preview cookie is `SameSite=None; Secure` in production, so the Studio can frame
the site from another origin.

## Where things are

| File                                 | What it does                                              |
| ------------------------------------ | --------------------------------------------------------- |
| `src/lib/tessera.server.ts`          | `read`: published reads, or drafts with the preview token |
| `src/lib/queries.ts`                 | The GraphQL queries and fragments                         |
| `src/params.ts`                      | The `[locale=locale]` matcher                             |
| `src/routes/[locale=locale]/`        | `/`, `/blog`, `/blog/[slug]`, `/events`, `/[slug]`        |
| `src/routes/preview/`                | Entering and leaving preview mode                         |
| `src/lib/components/Live.svelte`     | Live updates                                              |
| `src/lib/components/RichText.svelte` | Rich text with its embeds                                 |
