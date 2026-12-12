# Tessera

Tessera is an open-source (MIT) headless CMS built on [Convex](https://convex.dev): GraphQL-first, real-time, and self-hostable, with every feature free. It aims for full parity with Hygraph (content modeling, localization, stages, versions, workflows, federation) and adds schema changesets shared by the visual builder, schema-as-code and an AI Model Copilot, live content over WebSockets, and unlimited locales, stages and environments.

Documentation: <https://docs.tessera.example.com> (the same pages as [`docs/`](docs/FEATURES.md), built by `apps/docs`).

## Repository layout

```
apps/studio/              Editor app: TanStack Start + Solid 2, ui-sdk components, Tailwind v4
apps/docs/                Documentation site: renders docs/*.md, with search and llms.txt
apps/site/                Marketing site: one static page (Vite + Tailwind)
packages/core/            Pure TypeScript: schema validators, changeset engine, entry validation, indexing
packages/backend/         Convex schema and functions
packages/convex-solid/    Convex ↔ TanStack Solid Query bindings and Convex Auth for Solid
packages/ui/              Tessera component kit on ui-sdk (@ui-sdk/solid)
packages/client/          GraphQL Content API client, live queries, rich text rendering
packages/management/      Typed Management API client (schema, settings, tokens, environments)
packages/cli/             The `tessera` CLI: schema as code, migrations, environments, import/export, typegen
packages/importers/       Export bundles and importers from other CMSs (bundled into the CLI)
packages/app-sdk/         Build Studio apps: the iframe protocol, the SDK, React and Solid bindings
packages/visual-editing/  Click-to-edit for previews: content source maps, overlay, Studio bridge
packages/edge/            Optional Cloudflare Worker that caches the Content API at the edge
examples/starter/         TanStack Start (Solid) site reading the demo content live
examples/starter-*/       The same site on Next.js, Astro, SvelteKit and Nuxt (docs/STARTERS.md)
examples/app-hello/       A tiny Studio app (docs/APPS.md)
docker/                   Self-hosting: Dockerfile, production server, setup and backup scripts
docs/                     The documentation (served by apps/docs)
```

The workspace uses pnpm workspaces with a version catalog (`pnpm-workspace.yaml`) and Turborepo for tasks.

### Packages on npm

Once released, these are published to npm; everything else in the repository is private to it:

| Package                       | What it is                                                 |
| ----------------------------- | ---------------------------------------------------------- |
| `@tessera-cms/core`           | Schema model, changeset engine and entry validation        |
| `@tessera-cms/client`         | Content API client, live queries and rich text renderers   |
| `@tessera-cms/management`     | Management API client                                      |
| `@tessera-cms/cli`            | The `tessera` command                                      |
| `@tessera-cms/app-sdk`        | SDK for Studio apps                                        |
| `@tessera-cms/visual-editing` | Click-to-edit overlay and content source maps for previews |

## Prerequisites

- Node.js 22.12+, 24 or 26 (Convex's local backend deploys Node actions only on those major versions)
- pnpm 12 (`corepack enable` picks up the version in `package.json`)

## Getting started

```sh
pnpm install
pnpm dev        # `convex dev` (backend), the Studio (:3000), the starter (:3001), the docs site (:3002) and the marketing site (:3003)
```

The first `pnpm dev` starts a local Convex backend and writes its URL to `packages/backend/.env.local`. Open the Studio at http://localhost:3000 and sign up: the first account owns the install.

To fill a fresh install with demo content (every field type, localized entries, the field-type showcase and the starter's preview links), with `pnpm dev` running:

```sh
TESSERA_USERNAME=owner TESSERA_PASSWORD='choose-a-password' pnpm --filter @tessera-cms/backend seed:demo
```

It signs up that user if the install has none, creates the `demo` project, and only adds what's missing, so it's safe to run again.

Other tasks: `pnpm typecheck`, `pnpm test`, `pnpm lint`, `pnpm build`. See [CONTRIBUTING.md](CONTRIBUTING.md) for the checks a change needs.

The docs site alone: `pnpm --filter @tessera-cms/docs dev`. `pnpm --filter @tessera-cms/docs build` writes a static site to `apps/docs/dist` (each page as its own HTML file, plus `llms.txt`, `llms-full.txt` and every page's Markdown) for any static host; set `DOCS_BASE` to serve it under a path and `DOCS_SITE_URL` for absolute links in `llms.txt`.

To run a production build of the Studio without Docker: `pnpm --filter @tessera-cms/studio build`, then `pnpm --filter @tessera-cms/studio start` (port `PORT`, default 3000).

The marketing site alone: `pnpm --filter @tessera-cms/site dev`. `pnpm --filter @tessera-cms/site build` writes a static page to `apps/site/dist`. Its links come from `SITE_URL` (its own origin, for the canonical URL and social image), `SITE_REPO_URL` and `SITE_DOCS_URL`; the defaults are placeholders. The Studio screenshots are in `apps/site/public/screens`, and `public/og.png` is the social preview image.

Unfinished Studio features sit behind flags, off by default. Turn one on with its variable in `apps/studio/.env.local` and restart `pnpm dev`:

| Variable                            | Feature                                      |
| ----------------------------------- | -------------------------------------------- |
| `VITE_FLAG_TABLE_CELL_EDITING=true` | Edit field values in the entry table's cells |

## Self-hosting

Run Tessera on your own server with Docker Compose: the open-source Convex backend (SQLite by default, Postgres optional), its dashboard and the Studio.

```sh
cp docker/env.example .env   # set your URLs and ports
./docker/setup.sh            # admin key, deploys the functions, builds and starts the Studio
```

TLS with Caddy, Postgres, upgrades and the deployment settings are in [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md); scheduled backups and restore in [docs/BACKUPS.md](docs/BACKUPS.md).

## Deploying to Convex Cloud

One command deploys the backend to Convex Cloud and the Studio, as a static site, to Vercel, Netlify or Cloudflare:

```sh
export CONVEX_DEPLOY_KEY='prod:…'   # Convex dashboard → production deployment → Settings → Deploy keys
pnpm deploy:cloud --host vercel     # or netlify, cloudflare; --dry-run prints the commands
```

It checks the deploy key and the host login first, then prints the Studio URL and the deployment settings to set next (`SITE_URL`, AI and OAuth keys). Deploy buttons, Git-connected builds and a GitHub Actions workflow are in [docs/DEPLOY.md](docs/DEPLOY.md).

## Documentation

The full documentation is at <https://docs.tessera.example.com>. Good places to start:

- [Feature catalog](docs/FEATURES.md) and [roadmap](docs/ROADMAP.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Self-hosting](docs/SELF-HOSTING.md), [deploying to Convex Cloud](docs/DEPLOY.md), [backups](docs/BACKUPS.md)
- [GraphQL Content API](docs/CONTENT-API.md) and [Management API](docs/MANAGEMENT-API.md)
- [Schema as code (CLI)](docs/SCHEMA-AS-CODE.md) and [TypeScript types](docs/TYPEGEN.md)
- [Framework starters](docs/STARTERS.md)
- [Security model](docs/SECURITY.md)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues privately as described in [docs/SECURITY.md](docs/SECURITY.md#reporting-a-vulnerability), not in public issues.

## License

MIT, see [LICENSE](LICENSE). The ui-sdk packages (`@ui-sdk/*`) are Apache-2.0, which is compatible.
