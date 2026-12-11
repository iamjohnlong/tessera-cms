# Tessera

Tessera is an open-source (MIT) headless CMS built on [Convex](https://convex.dev): GraphQL-first, real-time, and self-hostable, with every feature free. It aims for full parity with Hygraph (content modeling, localization, stages, versions, workflows, federation) and adds schema changesets shared by the visual builder, schema-as-code and an AI Model Copilot, live content over WebSockets, and unlimited locales, stages and environments.

## Repository layout

```
apps/studio/            Editor app: TanStack Start + Solid 2, ui-sdk components, Tailwind v4
apps/docs/              Documentation site: renders docs/*.md, with search and llms.txt
apps/site/              Marketing site: one static page (Vite + Tailwind)
packages/core/          Pure TypeScript: schema validators, changeset engine, entry validation, indexing
packages/backend/       Convex schema and functions
packages/convex-solid/  Convex ↔ TanStack Solid Query bindings and Convex Auth for Solid
packages/ui/            Tessera component kit on ui-sdk (@ui-sdk/solid)
packages/client/        @tessera/client: GraphQL Content API client, live queries, rich text rendering
packages/management/    @tessera/management: typed Management API client (schema, settings, tokens, environments)
packages/cli/           @tessera/cli: schema as code (pull, plan, apply tessera.config.ts)
examples/starter/       TanStack Start (Solid) site reading the demo content live
examples/starter-*/     The same site on Next.js, Astro, SvelteKit and Nuxt (docs/STARTERS.md)
docker/                 Self-hosting: Dockerfile, production server, setup and backup scripts
docs/                   Feature catalog, architecture, roadmap, competitive research
```

The workspace uses pnpm workspaces with a version catalog (`pnpm-workspace.yaml`) and Turborepo for tasks.

## Prerequisites

- Node.js 22 or newer
- pnpm 12 (`corepack enable` picks up the version in `package.json`)

## Getting started

```sh
pnpm install
pnpm dev        # `convex dev` (backend), the Studio (:3000), the starter (:3001), the docs site (:3002) and the marketing site (:3003)
```

Other tasks: `pnpm typecheck`, `pnpm test`, `pnpm lint`, `pnpm build`.

The docs site alone: `pnpm --filter @tessera/docs dev`. `pnpm --filter @tessera/docs build` writes a static site to `apps/docs/dist` (each page as its own HTML file, plus `llms.txt`, `llms-full.txt` and every page's Markdown) for any static host; set `DOCS_BASE` to serve it under a path and `DOCS_SITE_URL` for absolute links in `llms.txt`.

To run a production build of the Studio without Docker: `pnpm --filter @tessera/studio build`, then `pnpm --filter @tessera/studio start` (port `PORT`, default 3000).

The marketing site alone: `pnpm --filter @tessera/site dev`. `pnpm --filter @tessera/site build` writes a static page to `apps/site/dist`. Its links come from `SITE_URL` (its own origin, for the canonical URL and social image), `SITE_REPO_URL` and `SITE_DOCS_URL`; the defaults are placeholders. The Studio screenshots are in `apps/site/public/screens`, and `public/og.png` is the social preview image.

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

- [Feature catalog](docs/FEATURES.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Competitive research](docs/COMPETITIVE-RESEARCH.md)
- [GraphQL Content API](docs/CONTENT-API.md)
- [Webhooks](docs/WEBHOOKS.md)
- [Schema as code (CLI)](docs/SCHEMA-AS-CODE.md)
- [TypeScript types (`tessera typegen`)](docs/TYPEGEN.md)
- [Framework starters](docs/STARTERS.md)
- [MCP server](docs/MCP.md)
- [AI: Copilot and AI Assist](docs/AI.md)
- [Usage and AI budgets](docs/USAGE.md)
- [Self-hosting](docs/SELF-HOSTING.md)
- [Deploying to Convex Cloud](docs/DEPLOY.md)
- [Backups and restore](docs/BACKUPS.md)

## License

MIT, see [LICENSE](LICENSE). The ui-sdk packages (`@ui-sdk/*`) are Apache-2.0, which is compatible.
