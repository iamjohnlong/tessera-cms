# Tessera

Tessera is an open-source (MIT) headless CMS built on [Convex](https://convex.dev): GraphQL-first, real-time, and self-hostable, with every feature free. It aims for full parity with Hygraph (content modeling, localization, stages, versions, workflows, federation) and adds schema changesets shared by the visual builder, schema-as-code and an AI Model Copilot, live content over WebSockets, and unlimited locales, stages and environments.

## Repository layout

```
apps/studio/            Editor app: TanStack Start + Solid 2, ui-sdk components, Tailwind v4
packages/core/          Pure TypeScript: schema validators, changeset engine, entry validation, indexing
packages/backend/       Convex schema and functions
packages/convex-solid/  Convex ↔ TanStack Solid Query bindings and Convex Auth for Solid
packages/ui/            Tessera component kit on ui-sdk (@ui-sdk/solid)
packages/client/        @tessera/client: GraphQL Content API client, live queries, rich text rendering
packages/cli/           @tessera/cli: schema as code (pull, plan, apply tessera.config.ts)
examples/starter/       TanStack Start (Solid) site reading the demo content live
docs/                   Feature catalog, architecture, roadmap, competitive research
```

The workspace uses pnpm workspaces with a version catalog (`pnpm-workspace.yaml`) and Turborepo for tasks.

## Prerequisites

- Node.js 22 or newer
- pnpm 12 (`corepack enable` picks up the version in `package.json`)

## Getting started

```sh
pnpm install
pnpm dev        # runs `convex dev` (backend) and `vite dev` (studio) together
```

Other tasks: `pnpm typecheck`, `pnpm test`, `pnpm lint`, `pnpm build`.

Unfinished Studio features sit behind flags, off by default. Turn one on with its variable in `apps/studio/.env.local` and restart `pnpm dev`:

| Variable                            | Feature                                      |
| ----------------------------------- | -------------------------------------------- |
| `VITE_FLAG_TABLE_CELL_EDITING=true` | Edit field values in the entry table's cells |

## Documentation

- [Feature catalog](docs/FEATURES.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Competitive research](docs/COMPETITIVE-RESEARCH.md)
- [GraphQL Content API](docs/CONTENT-API.md)
- [Webhooks](docs/WEBHOOKS.md)
- [Schema as code (CLI)](docs/SCHEMA-AS-CODE.md)
- [MCP server](docs/MCP.md)
- [AI: Copilot and AI Assist](docs/AI.md)

## License

MIT, see [LICENSE](LICENSE). The ui-sdk packages (`@ui-sdk/*`) are Apache-2.0, which is compatible.
