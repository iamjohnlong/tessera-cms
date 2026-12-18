---
"@zelto/client": minor
"@zelto/management": minor
"@zelto/cli": minor
"@zelto/app-sdk": minor
"@zelto/visual-editing": minor
---

Tessera is now Zelto (zelto.dev). Everything that carried the name changed with it:

- Packages: `@tessera-cms/*` → `@zelto/*`. The CLI is `zelto` and reads `zelto.config.ts`.
- Environment variables: `TESSERA_*` → `ZELTO_*`, on the deployment and in frontends (`VITE_ZELTO_URL`, `PUBLIC_ZELTO_TOKEN`, …). Copy each value to its new name before deploying.
- HTTP: `X-Zelto-Project`, `X-Zelto-Environment`, `X-Zelto-Stega`, `X-Zelto-Source-Map`, `Zelto-Locales`; webhooks are signed with `Zelto-Signature`; the edge Worker's purge path is `/__zelto/purge`.
- Visual editing: `data-zelto-*` attributes, `window.ZeltoVisualEditing`; apps: `window.ZeltoApp`.
- SCIM groups that grant a project role are named `zelto:<projectSlug>:<roleKey>`.
- New secrets start with `zlt_` (API, preview and OAuth access tokens), `zltr_` (refresh tokens) and `zscim_` (SCIM tokens). Tokens issued with the old `tsr_`, `tsrr_` and `tscim_` prefixes keep working until revoked.
