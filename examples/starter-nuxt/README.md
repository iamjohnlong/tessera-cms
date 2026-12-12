# Tessera starter (Nuxt)

The demo site on Nuxt 4 and Vue: a home page built from page blocks, a blog with a category
filter, post pages with rich text, events, and any other published page by slug, in English and
German (`/en/…`, `/de/…`; German falls back to English). It shows the same content as the
[TanStack Start starter](../starter); [docs/STARTERS.md](../../docs/STARTERS.md) compares the five.

- **A content endpoint** (`server/api/content/[name].get.ts`) runs the site's own queries with
  `createHttpClient` from `@tessera-cms/client`, so the API token never reaches the browser.
- **`useContent(name, variables)`** loads a query through it with `useAsyncData`, typed by the
  query's name, on the server and on navigation.
- **Live.** In the browser `useContent` follows the same query over Tessera's WebSocket and
  refreshes when its result changes.
- **Rich text** is the `RichText` component of `@tessera-cms/client/vue`, with SFCs for the embeds.
- **Preview** is a cookie set by `/preview`, with click-to-edit from `@tessera-cms/visual-editing`.

## Run it

1. Seed the demo content: `TESSERA_USERNAME=… TESSERA_PASSWORD=… pnpm --filter @tessera-cms/backend seed:demo`.
2. In the Studio, open **Settings → API tokens** and create a token that reads published content.
3. Copy `.env.example` to `.env.local` and fill it in.
4. `pnpm --filter @tessera-cms/example-starter-nuxt start:dev`, then open http://localhost:3008.
   The root `pnpm dev` doesn't start the framework starters.

`build` writes the Nitro server to `.output/`, and `start` runs it.

| Variable                       | What it is                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------- |
| `TESSERA_URL`                  | The deployment's HTTP actions URL (`https://<deployment>.convex.site`)                      |
| `TESSERA_TOKEN`                | An API token that reads published content; it stays on the server                           |
| `NUXT_PUBLIC_TESSERA_LIVE_URL` | Optional, for live updates: the Convex deployment URL (`https://<deployment>.convex.cloud`) |
| `NUXT_PUBLIC_TESSERA_TOKEN`    | Optional, for live updates: a published-only token; it ships to the browser                 |

The server reads the first two when it runs (`NUXT_TESSERA_URL` and `NUXT_TESSERA_TOKEN` work too,
as runtime config). Nuxt reads `.env.local` because the scripts pass `--dotenv .env.local`.

## Preview mode

Set a model's preview URL (**Settings → Preview**) to:

```
http://localhost:3008/preview?token={token}&to=/{locale}/blog/{slug}
```

(`/{locale}/{slug}` for pages, `/{locale}/events` for events, `/{locale}` for Site settings.)
`/preview` checks the token and keeps it in an httpOnly cookie. The content endpoint then reads
with it instead of the site's token: drafts with stega, so the overlay outlines content on hover
and a click opens its field in the Studio. Saved drafts show up without a reload. **Exit preview**
(`/preview/exit`) returns to the published site.

## Typed queries

`shared/queries.ts` is written with `graphql()` from `shared/tessera.gen.ts`, which
[`tessera typegen`](../../docs/TYPEGEN.md) generates from the environment's schema. Typegen reads
`.ts` files, so queries live there rather than in `.vue` files; `QUERIES` names the ones the
content endpoint runs. The generated file is committed; regenerate it after changing a query or
the schema:

```sh
pnpm --filter @tessera-cms/example-starter-nuxt typegen        # writes shared/tessera.gen.ts
pnpm --filter @tessera-cms/example-starter-nuxt typegen:check  # exits with 1 when it's out of date
```

## Deploying

Any Node host (`node .output/server/index.mjs`), or another Nitro preset (Vercel, Netlify,
Cloudflare). The preview cookie is `SameSite=None; Secure` in production, so the Studio can frame
the site from another origin.

## Where things are

| File                               | What it does                                                     |
| ---------------------------------- | ---------------------------------------------------------------- |
| `server/utils/tessera.ts`          | `readContent`: published reads, or drafts with the preview token |
| `server/api/content/[name].get.ts` | The content endpoint                                             |
| `shared/queries.ts`                | The GraphQL queries and fragments                                |
| `app/composables/useContent.ts`    | Loading a query, and keeping it live                             |
| `app/pages/[locale]/`              | `/`, `/blog`, `/blog/[slug]`, `/events`, `/[slug]`               |
| `server/routes/preview/`           | Entering and leaving preview mode                                |
| `app/components/RichText*.vue`     | The rich text embeds                                             |
