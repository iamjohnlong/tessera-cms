# MCP server

AI clients (Claude, Cursor, any MCP client) can work with an environment's content through the MCP server at `{CONVEX_SITE_URL}/mcp`, over Streamable HTTP (POST only; no server-sent stream).

## Connect

Create a token under **Settings → API tokens** and give the client the URL and the token as a bearer token:

```json
{
  "mcpServers": {
    "tessera": {
      "url": "https://your-deployment.convex.site/mcp",
      "headers": { "Authorization": "Bearer tsr_…" }
    }
  }
}
```

The token decides what the agent may do. A read-only token lists only the read tools.

## Tools

| Tool                               | Needs   | Does                                                                                                                                                                 |
| ---------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_schema`                       | read    | Models, fields, enumeration values, reference targets, taxonomies with their first 100 terms, hierarchical models, and the ids schema proposals use                  |
| `list_terms`                       | read    | Every term of a [taxonomy](TAXONOMIES.md); agents read terms and tag entries with them, but people edit terms in the Studio                                          |
| `find_entries`                     | read    | Lists a model's entries, with `where`, `orderBy`, `first`, `skip`, `stage`, `locale`, `select` and `populate`, as in the [REST API](CONTENT-API.md#rest-api)         |
| `get_entry`                        | read    | Reads one entry, or a singleton's                                                                                                                                    |
| `create_entry`                     | create  | Creates a draft (a singleton's entry is created or changed)                                                                                                          |
| `update_entry`                     | update  | Changes a draft; fields left out keep their value                                                                                                                    |
| `publish_entry`, `unpublish_entry` | publish | Publishes or unpublishes, in every locale or the ones given, to `to` / from `from` (`PUBLISHED` by default; the tool lists the token's stages, custom ones included) |
| `delete_entry`                     | delete  | Deletes an entry                                                                                                                                                     |
| `propose_schema_change`            | schema  | Stores schema ops as a draft changeset; nothing changes until someone applies it                                                                                     |

Writes go through the same validation, audit log (as `token:<id>`) and webhooks as the Content APIs. A failed call returns the API's error (`{ error: { code, message, details } }`) with `isError` set, so the agent can correct itself.

Schema proposals appear under **Schema → Proposed changes** for people who can change the schema, listing each change. **Apply** asks first when the change deletes content; a proposal made against an older schema can only be discarded.
