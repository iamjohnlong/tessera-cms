# Publishing

## Stages

Every environment has two system stages: **Draft**, where every edit goes, and **Published**. Publishing copies an entry's draft into a stage. Custom stages such as **QA** or **Staging** sit beside them, so a frontend, a reviewer or an API token can read content that's ready for review before it goes live.

Manage stages under **Settings → Stages** (it needs _Change settings_):

- **Add stage:** a name, a color, and an API ID such as `QA` (upper case: a letter, then letters, digits or underscores, at most 32). The API ID names the stage in the APIs and can't change later.
- **Edit:** rename or recolor any stage, system stages included.
- **Move up / down:** change the order the Studio shows the stages in. Draft stays first.
- **Delete stage** (⋯ menu): custom stages only. If entries are still in the stage, you're asked to confirm. The entries are then taken out of the stage in the background; their drafts and other stages are kept. Versions published to the stage stay in the entries' history. API tokens, webhooks and public API access that list the stage can't use it any more.

Every change is recorded in the audit log.

### Publishing to a stage

In the entry editor, the Publish menu has **Publish to <stage>** for each custom stage you may publish to. Publishing to a stage:

- saves the draft and copies it, in all its locales, into the stage;
- records a version, which appears in the entry's history with the stage name;
- checks unique fields against the entries already in that stage. A slug used in QA can still be published to Published by another entry;
- fires `entry.publish` webhooks with the stage.

The **Details** card on the entry lists each custom stage and whether the entry is in it. **×** next to a stage takes the entry out of it (an unpublish from that stage). In the content list, the stage switch above the table shows any stage, custom ones with their color. The Status column shows the entry's Draft/Published status plus a colored badge for each custom stage it's in.

The APIs work the same way: GraphQL `stage:` arguments and the `Stage` enum, `publish…(to:)` and `unpublish…(from:)`, REST's `stage` parameter and `to`/`from` publish bodies, the MCP tools' `stage`, `to` and `from`, and `documentInStages` all include custom stages. API tokens and public API access read only the stages chosen for them. See [CONTENT-API.md](./CONTENT-API.md).

### Stage permissions

The _Publish_ permission lets a role publish and unpublish. A **custom role** can be limited to some stages: in **Settings → Roles**, edit the role, untick **Every stage** under **Publish to**, and tick the stages it may use. For example, a "QA reviewer" role can publish to QA but not to Published.

- The limit applies to publishing into a stage and to unpublishing from it, wherever it happens: the editor, bulk actions, schedules and releases.
- Stages are matched by API ID in every environment of the project.
- System roles (Owner, Admin, Developer, Editor) and instance owners and admins always publish to every stage.
- Nobody can give a role stages they can't publish to themselves, or give a role that publishes everywhere while they're limited.
- A blocked publish fails with `FORBIDDEN` ("Your role can't publish to the PUBLISHED stage").

API tokens aren't limited by roles: they publish only to stages they can read (see API tokens in [CONTENT-API.md](./CONTENT-API.md)).

### When publishing is blocked

Publishing checks everything before it changes anything, and lists every problem at once:

- each locale being published: required fields, validations, references to entries that were deleted or whose model is no longer allowed, and banned terms when the [brand kit](./BRAND-KIT.md) blocks them;
- unique values another entry already holds in the target stage.

In the editor, the fields of the locale on screen show their errors, and a panel above the fields (**3 problems block publishing**) lists all of them by locale: shared fields under **All locales**, then each language, with **Open <language>** to switch to it, where its fields show their own. The panel stays until the next publish goes through, or **Dismiss**. The APIs return the same list in one `VALIDATION_FAILED` error ([CONTENT-API.md](./CONTENT-API.md#mutations)).

## Scheduling

Publish or unpublish one entry at a set time. In the entry editor's ⋯ menu, choose **Schedule publish…** (or **Schedule unpublish…** for a published entry):

- Pick the date and time in your own time zone; the dialog shows which one (e.g. `Europe/Berlin (GMT+1)`). The time is saved in UTC. Quick picks: in 1 hour, tomorrow at 9:00, next Monday at 9:00.
- Choose the stage (Published by default) and, with several locales, only some locales. Leave locales empty for all of them.
- It needs the _Publish_ permission.

The entry's **Scheduled** card in the sidebar lists what's planned for it; its ⋯ menu reschedules or cancels.

When the time comes, the action runs **as the person who scheduled it** (or the API token), through the same publish path as the Publish button: it validates, checks unique fields, records a version, writes the audit log and fires the `entry.publish` / `entry.unpublish` webhooks. Their permission is checked then, not when they scheduled it. If anything fails, nothing changes and the schedule is marked **Failed** with the reason, for example:

- `FORBIDDEN`: "The person who scheduled this is no longer allowed to publish (content:publish)", or they left the project.
- `VALIDATION_FAILED`: the draft has errors (all of them are kept with the schedule: every locale's, unique values already taken in the stage, and references to entries that are gone).
- `CONTENT_FROZEN`, or `NOT_FOUND` when the entry was deleted.

Rescheduling hands the schedule over to whoever moved it.

## Releases

A release is a named group of actions that go live together: publish an entry (to a stage, Published by default, optionally only some locales) or unpublish it. Open **Releases** under Content in the sidebar.

- **Create** a release with **New release**. Rename it, change its description, merge it or delete it from the ⋯ menu. Deleting a release never changes its entries.
- **Add entries** from the release page (**Add entries**), from an entry's ⋯ menu (**Add to release…**), or from the content list: select rows and choose **Add to release** in the bulk bar. An entry is in a release once; adding it again replaces its action. On the release page, an item's ⋯ menu switches it between publish and unpublish or removes it.
- **Check** runs every item's publish checks (validation, unique fields, permissions, content freezes) without changing anything, in order, so two items publishing the same slug clash. Problems show next to each item. The check also says whether the release fits one transaction.
- **Run now**, or **Schedule…** it for a time (in your time zone). A scheduled release can be unscheduled. It runs as whoever ran or scheduled it, and that person's permission to publish is checked for every item when it runs.
- **Merge into…** moves every entry into another open release and deletes this one. Where both releases have the same entry, the other release's action wins.

### All or nothing

A release runs in **one transaction** when it fits: every item applies, or none does. If one item fails, the release is marked **Failed** with that item's reason ("Nothing was published: …"), the item is marked, and nothing changes. Fix it and run the release again.

Whether it fits is estimated from each entry's documents before the run: the documents and versions written, the filter-index and reference rows replaced, the schema read, the audit entry and the webhook deliveries. A release may use three quarters of Convex's per-transaction limits (16,000 writes, 16 MiB written, 32,000 documents and 16 MiB read). Typical entries fit about 500 to a release; large entries or big schemas fewer.

A bigger release runs only if **Allow a non-atomic run** is on (edit the release). It then runs in batches, each its own transaction, with progress on the release page. Items that fail are listed with their reason and the release ends **Partly failed**; the others stay published. Running it again retries only the failed items. Without the setting, a too-big release fails with `TOO_LARGE` before changing anything.

Statuses: **Open** → **Scheduled** → **Running** → **Done**, **Failed** or **Partly failed**.

### Release perspective

Preview what a release will publish before it runs. The GraphQL API takes a `release` argument on every query:

```graphql
{
  posts(stage: PUBLISHED, release: "<release id>") {
    title
    slug
  }
}
```

In the release's stage, its publish items read from the draft (the locales it publishes, plus shared fields) and its unpublish items are hidden; everything else reads as usual. Filters, ordering and references all apply to the result. It shows drafts, so it needs a token that can read the `DRAFT` stage (preview tokens can; the Studio's API playground always can). Items that already ran are read from the stage itself. The REST API doesn't take a release.

## Scheduled view

**Scheduled** (under Content in the sidebar) shows a month calendar of scheduled publishes, unpublishes and releases, each linking to its entry or release, colored by status. Below it, the agenda lists them as **Upcoming**, **Completed** or **Failed**, with the reason for failures; upcoming ones can be rescheduled or cancelled from their ⋯ menu. The project's home page shows the next five in its **Scheduled** card.

## Version history

Every publish records a version of the entry: what it copied to the stage, per locale, numbered across stages (revision 1, 2, …). A publish whose content the stage already holds (the shared fields and every published locale equal to the draft's) records nothing: no version, audit row or `entry.publish` webhook, and the revision stays. It still needs the same permissions and passes the same checks. The editor's history lists them for comparing and restoring, and the Content API reads them: `history` and `version(revision:)` in GraphQL, `/<collection>/<id>/versions` in REST (see [CONTENT-API.md](./CONTENT-API.md#queries)).

**Settings → Stages → Version history** sets how long an environment keeps them. By default it keeps them forever; with **Delete old versions** on, versions older than the given number of days (1 to 36,500) are deleted hourly, and right away when the setting is saved. Only past versions go: live content in every stage stays as it is, and a deleted version can't be restored or compared. A version that published only some locales reads the others from earlier versions, so once those are gone it reads only what it published itself. Changing the setting needs `settings:write` and is recorded in the audit log (`versions.retention`).

## API

- GraphQL: `schedulePublish<Model>(where, locales, to, at)` and `scheduleUnpublish<Model>(where, locales, from, at)`, with `at` an ISO-8601 UTC date-time; see [CONTENT-API.md](./CONTENT-API.md#mutations).
- Management API, with an API token: `GET /management/v1/releases` (releases with their items; needs content read), `GET /management/v1/schedules` (pending scheduled actions), and `POST /management/v1/releases/run` with `{ "releaseId": "…" }` (needs publish; runs as the token).

Every schedule and release change is recorded in the audit log (`schedule.*`, `release.*`), as is each publish they make.
