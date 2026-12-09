# Projects: cloning, templates and schema import

ORG-03. One Tessera install hosts many projects. Instance owners and admins create them from scratch, from a template, or as a clone of another project.

## Clone a project

Settings → General → **Copy this project → Clone project** (needs `project:admin` on the project, and an instance owner or admin).

**What's copied:**

- Every environment, keeping its apiId and which one is primary, with:
  - its schema (stable model, field and enumeration ids kept), taxonomies and terms;
  - locales, stages, glossary, brand kit, workflows, public API access, preview URLs, shared content views, content freezes;
  - remote sources (without their access tokens).
- Environment aliases.
- Custom roles, with their content rules and field access.
- Webhooks, **switched off**, each with a new signing secret.
- Optionally, **content and assets**: every entry in every stage with its documents, references pointing at the clone's own entries, and assets. Asset files are shared with the source, not duplicated; a file is deleted only with the last asset using it. Optionally also version history.

**What isn't:** members (the cloner is the clone's only member, as owner), API tokens, invitations, entries in the trash, the audit log, change feed, usage history, delivery, search, semantic and export settings, AI agents and their runs.

The schema and settings are copied at once; content follows in the background, one environment clone job per environment. The drawer, and Settings → General of the new project, show the progress per environment. You can open and use the new project meanwhile.

To remove a scratch clone, delete it under Settings → General → Danger zone (type its slug to confirm). The project disappears at once and its content is purged in the background; the source project is untouched.

## Project templates

- **Save as template** (Settings → General → Copy this project; needs `settings:write`, and an instance owner or admin) keeps the current environment's schema, locales, stages, brand kit and workflows in the instance. With "Include sample content", its entries (up to 200, as you can read them) and taxonomy terms come along; assets don't. A template must fit in 900 KB.
- **New project** offers saved templates after the starter templates (Blog, Docs, Marketing, E-commerce, Multi-brand). Picking one creates the project's `main` environment with the template's locales and stages, applies its schema as one changeset, and adds its brand kit and workflows. Sample content is imported in the background, published where it was published.
- Delete a saved template with the trash button on its tile. Projects made from it keep what they got.

## Schema import across projects

Schema → Import schema copies models, components, enumerations and taxonomies from another project's environment (or a starter template) into a draft changeset ([SCHEMA.md](./SCHEMA.md), MOD-12). Pick "Another project", then the project and environment; reading it takes `content:read` there.
