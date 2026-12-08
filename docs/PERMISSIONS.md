# Permissions

Who may do what in a project: **roles** hold **permissions**; a custom role can also have **content rules** (which entries its members may act on) and **field access** (which fields they can't see or change). API tokens follow the same model. Everything here is enforced by the backend on every path: the Studio, GraphQL, REST, the live client, MCP, exports, bulk actions and scheduled publishing. The Studio only hides what the server would refuse anyway.

## Roles and permissions

Every project starts with six **system roles**; they can't be changed or deleted:

| Role        | Permissions                                                           |
| ----------- | --------------------------------------------------------------------- |
| Owner       | everything                                                            |
| Admin       | everything                                                            |
| Developer   | everything except _Administer the project_ and _Manage members_       |
| Editor      | every content permission, and _See settings_                          |
| Contributor | _Read content_, _Create entries_, _Change drafts_, and _See settings_ |
| Viewer      | _Read content_                                                        |

**Custom roles** (Settings → Roles → Create role) hold any set of permissions, always including _Read content_. The content permissions are:

| Permission        | Allows                                 |
| ----------------- | -------------------------------------- |
| `content:read`    | reading entries, versions and comments |
| `content:create`  | creating entries                       |
| `content:update`  | editing drafts                         |
| `content:delete`  | deleting entries                       |
| `content:publish` | publishing and unpublishing            |

A custom role can also be limited to some stages to publish to (see [Stages](./PUBLISHING.md#stages)). Instance owners and admins pass every check in every project.

## Content rules

A custom role's permissions are its **ceiling**. Content rules narrow them per action:

- An action **no rule names** works as the permission says, everywhere.
- Once at least one rule names an action, members may do it **only where one of those rules matches**.
- Rules never grant anything: a rule naming _Publish_ does nothing for a role without `content:publish`.

Each rule has:

- **Actions:** Read, Read versions, Create, Update, Delete, Publish, Unpublish, Move in workflow (`transition`), Comment.
- **Models, Locales, Stages, Environments:** each empty means "every". Stages apply to Read, Read versions, Publish and Unpublish (the stage read, published to or unpublished from); the other actions act on drafts, so stages don't limit them.
- **Conditions** (_Only when_): tests on the entry's own fields, all of which must hold. A rule with conditions names exactly one model. Operators: **is**, **is not** and **is one of**; on list and reference fields, _is_ and _is one of_ match when any item does (Hygraph's `_some`), and _is not_ when none does. Fields that can be tested: text-like (string, slug, email, URL), numbers, booleans, dates, enumerations (by value apiId) and references (by entry id).

**Conditions on localized fields are evaluated in the locale being acted on**, with that locale's fallbacks for reads. Editing the German version of a post judges the German values; publishing several locales checks each one. Hygraph can't filter permissions on localized fields; Tessera can.

How each action is judged:

| Action             | Judged on                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Read               | the entry in the stage and locale read; entries that don't match are left out of every list and answer "not found" |
| Read versions      | each published revision or draft snapshot, in its own locale and stage                                             |
| Create             | the new entry in its locale                                                                                        |
| Update             | the draft in the locale edited, both before and after the edit: an edit can't move an entry out of its rules       |
| Publish, Unpublish | every locale published or unpublished, in the target (or source) stage                                             |
| Delete             | every locale of the draft                                                                                          |
| Comment            | at least one locale of the draft                                                                                   |
| Move in workflow   | the entry as a workflow passes it, with its own step rules on top                                                  |

### Example

_Editors in Germany can edit and publish only German content of Posts in category News._

Create a custom role _German news desk_ with _Read content_, _Change drafts_ and _Publish_, then under **Access → Content rules** add one rule:

- Actions: Update, Publish, Unpublish
- Models: Post
- Locales: German (de)
- Only when: _Category_ **is** _News_

Members of this role can still read every post (no rule names Read), but they can save and publish a post only in German, only while its German category is News, and they can't change that category to something else. Add a second rule with the action Read and the same condition to hide everything else from them as well.

In code (the shape `roles.create` and `roles.update` take):

```ts
contentRules: [
  {
    actions: ["update", "publish", "unpublish"],
    modelIds: ["mdl_post"],
    locales: ["de"],
    where: [{ fieldId: "fld_category", op: "eq", value: "News" }],
  },
],
```

Rules store stable model and field ids, so renaming an apiId never breaks them. Enumeration values are stored by apiId: rename a value and update the rules that name it.

## Field access

Per custom role and model, any field can be:

- **Visible:** the default.
- **Read-only:** shown and returned, but no write may change it. A write that sends it unchanged (as the Studio's forms do) is fine; a write that changes it fails with `FORBIDDEN` and `details.field`, naming the field. The rest of an edit that leaves the field alone goes through.
- **Hidden:** never returned and never writable. Hidden fields are left out of the Studio editor and lists, search results (a hit that only a hidden field matched is dropped), versions and comparisons, exports, find & replace, comments on that field, the REST API (the field isn't in the output), GraphQL (the field resolves to `null`), the live client and MCP. They can't be filtered, sorted or ordered on.

Publishing isn't a field write: a member may publish an entry whose read-only or hidden fields someone else filled. Restoring a whole version leaves the fields the member can't change as they are.

## API tokens

An API token holds its own permissions and stages (**Settings → API tokens**). It can also **follow a custom role**: it then gets that role's content rules and field access, and its permissions must be ones the role has. A token whose role has been deleted reads and writes nothing; a role that tokens follow can't be deleted until they're revoked or moved.

Preview tokens (the Studio's side-by-side preview and shared preview links) follow the creating member's role when it has content rules or field access, so a preview never shows more than its creator can see.

## Nobody hands out more than they have

Creating or changing a role, giving a role to a member or invitation, and creating a token all check the caller's own access:

- The new role's permissions (and publish stages) must be ones the caller holds.
- If the caller's own role has rules for an action the new role's permissions allow, the new role must have rules for it too, and **every one of them must fit inside one of the caller's**: the same or fewer models, locales, stages and environments, and at least the same conditions.
- Every field hidden from the caller must be hidden in the new role; every field read-only for the caller must be read-only or hidden.

So a member limited to German content can create a role limited to German Posts, but not one limited to nothing, and they can't mint a token without a role. Changing an existing role also needs the caller's access to cover what the role allows now.

## Limits

- Up to 50 rules per role, 10 conditions per rule and 500 field access entries.
- Conditions test a model's own top-level fields, not fields inside components.
- Read filtering happens after a page is read: a page of results (Studio list, GraphQL, REST) can hold fewer entries than asked for while more remain. Keep paging until the end.
- The project home's entry counts per model are totals; its list of recent edits is filtered.
- The OpenAPI document and the GraphQL schema still describe hidden fields; their values are never returned.
- Content rules apply to members with custom roles and to tokens that follow one. System roles, instance owners and admins aren't limited by them.
