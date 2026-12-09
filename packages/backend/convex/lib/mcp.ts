import type { ModelDef, SchemaOp, SchemaSnapshot } from "@tessera/core";
import { DRAFT_STAGE, schemaOpV } from "@tessera/core";
import { v } from "convex/values";
import { validate } from "convex-helpers/validators";
import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import { collectionOf } from "./restApi";

/**
 * The MCP server (`POST /mcp`, Streamable HTTP without streaming): JSON-RPC 2.0 messages from an
 * AI client, authenticated with an API token. Tools read and write content through the REST
 * API's functions, so they get the same permissions, validation, audit log and webhooks as any
 * other client; schema changes are only proposed, as draft changesets for a person to apply.
 */

const SUPPORTED_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "tessera", version: "0.1.0" };

interface Message {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: unknown;
}

interface Session {
  ctx: ActionCtx;
  token: string;
  permissions: readonly string[];
  environment: string;
  /** The stages the token may read and publish to. */
  stages: readonly string[];
  snapshot: SchemaSnapshot;
  /** Each taxonomy's first terms (`list_terms` has them all); see management.context. */
  taxonomies: readonly {
    apiId: string;
    terms: { id: string; apiId: string; name: string; parentId: string | null }[];
    truncated: boolean;
  }[];
}

type Json = Record<string, unknown>;

interface Tool {
  name: string;
  description: string;
  /** The permission a token needs for the tool to be listed and to run. */
  permission: string;
  inputSchema: { type: "object"; properties: Record<string, Json>; required?: string[] };
  run: (session: Session, args: Json) => Promise<{ status: number; body: string }>;
}

const modelArg = {
  type: "string",
  description: "The model's apiId, as get_schema lists it (e.g. Post).",
};
const idArg = { type: "string", description: "The entry id; leave out for a singleton." };
const localeArg = { type: "string", description: "A locale code; the default locale if left out." };

function modelOf(session: Session, args: Json): ModelDef {
  const model = session.snapshot.models.find(
    (candidate) => candidate.apiId === args.model && candidate.kind !== "component",
  );
  if (!model) {
    throw new ToolError(`No model "${String(args.model)}"; get_schema lists the models.`);
  }
  return model;
}

class ToolError extends Error {}

const text = (value: unknown) => (typeof value === "string" ? value : undefined);

/** The `locale` a write is made in, as a query parameter. */
function localeParams(args: Json): Record<string, string> {
  const locale = text(args.locale);
  return locale ? { locale } : {};
}

/** Query parameters for the REST read functions, from tool arguments. */
function readParams(args: Json): Record<string, string> {
  const params: Record<string, string> = {};
  for (const key of ["stage", "locale", "orderBy"] as const) {
    const value = text(args[key]);
    if (value) params[key] = value;
  }
  for (const key of ["first", "skip", "populate"] as const) {
    if (typeof args[key] === "number") params[key] = String(args[key]);
  }
  if (args.where !== undefined) params.where = JSON.stringify(args.where);
  if (Array.isArray(args.select)) params.select = args.select.join(",");
  return params;
}

const entryPath = (session: Session, args: Json, action?: string) => {
  const model = modelOf(session, args);
  const id = text(args.id);
  if (model.kind !== "singleton" && !id) throw new ToolError(`Give the ${model.apiId} entry's id.`);
  return {
    collection: collectionOf(model),
    ...(model.kind === "singleton" || !id ? {} : { id }),
    ...(action ? { action } : {}),
  };
};

const write = (
  session: Session,
  method: string,
  path: { collection: string; id?: string; action?: string },
  params: Record<string, string>,
  body?: unknown,
) =>
  session.ctx.runMutation(internal.rest.write, {
    token: session.token,
    method,
    path,
    params,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

/** A compact schema for a model to read: what it can query and write. */
function describeSchema(snapshot: SchemaSnapshot) {
  const name = (id: string) => snapshot.models.find((model) => model.id === id)?.apiId ?? id;
  return {
    models: snapshot.models.map((model) => ({
      apiId: model.apiId,
      kind: model.kind,
      // Hierarchies (docs/TAXONOMIES.md): entries have a parent; move them in the Studio.
      ...(model.hierarchical ? { hierarchical: true } : {}),
      // Variants (docs/VARIANTS.md): `variant` fields differ per segment; read with `segments`.
      ...(model.variants ? { variants: true } : {}),
      ...(model.description ? { description: model.description } : {}),
      titleField: model.fields.find((field) => field.id === model.titleFieldId)?.apiId,
      // Editor layout only: groups don't change what the content APIs read or write.
      ...(model.groups
        ? {
            editorGroups: model.groups.map(({ apiId, displayName, kind }) => ({
              apiId,
              displayName,
              kind,
            })),
          }
        : {}),
      fields: model.fields.map((field) => ({
        apiId: field.apiId,
        type: field.type,
        ...(field.groupId
          ? { group: model.groups?.find((group) => group.id === field.groupId)?.apiId }
          : {}),
        ...(field.description ? { description: field.description } : {}),
        ...(field.list ? { list: true } : {}),
        ...(field.required ? { required: true } : {}),
        ...(field.unique ? { unique: true } : {}),
        ...(field.localized ? { localized: true } : {}),
        ...(field.filterable ? { filterable: true } : {}),
        ...(field.variant ? { variant: true } : {}),
        ...(field.config?.enumerationId
          ? {
              values: snapshot.enumerations
                .find((enumeration) => enumeration.id === field.config?.enumerationId)
                ?.values.map((value) => value.apiId),
            }
          : {}),
        ...(field.config?.allowedModelIds
          ? { models: field.config.allowedModelIds.map(name) }
          : {}),
        ...(field.config?.allowedComponentIds
          ? { components: field.config.allowedComponentIds.map(name) }
          : {}),
        // Remote content (docs/REMOTE-CONTENT.md): what the field reads; remote fields are
        // read-only, external references take {source, type, id, label?}.
        ...(field.config?.remoteType
          ? { remoteSource: field.config.remoteSourceId, remoteType: field.config.remoteType }
          : {}),
        // Taxonomy fields take term apiIds (or ids) of their taxonomy; get_schema lists terms.
        ...(field.type === "taxonomy"
          ? {
              taxonomy: snapshot.taxonomies?.find(
                (taxonomy) => taxonomy.id === field.config?.taxonomyId,
              )?.apiId,
              ...(field.config?.leafOnly ? { leafOnly: true } : {}),
              ...(field.config?.rootTermId ? { rootTermId: field.config.rootTermId } : {}),
            }
          : {}),
      })),
    })),
  };
}

const TOOLS: Tool[] = [
  {
    name: "get_schema",
    description:
      "The environment's models and their fields: types, flags, enumeration values, what references point to and which taxonomy a taxonomy field takes terms of. `taxonomies` lists each taxonomy's terms (the first 100; list_terms has all); a taxonomy field is written as term apiIds, and a `leafOnly` field takes only terms without children, a field with `rootTermId` only that term and the ones below it. Terms are edited by people in the Studio, not by agents. `hierarchical` models have parent entries (filters `parent`, `_descendants_of`, `path`). `editorGroups` are Studio tabs/sections (layout only). Model, field and group ids are in `ids` and taxonomy ids in `taxonomyIds`, for propose_schema_change.",
    permission: "content:read",
    inputSchema: { type: "object", properties: {} },
    run: async (session) => ({
      status: 200,
      body: JSON.stringify({
        environment: session.environment,
        stages: session.stages,
        ...describeSchema(session.snapshot),
        taxonomies: session.taxonomies,
        ids: session.snapshot.models.map((model) => ({
          model: model.apiId,
          id: model.id,
          fields: Object.fromEntries(model.fields.map((field) => [field.apiId, field.id])),
          ...(model.groups
            ? { groups: Object.fromEntries(model.groups.map((group) => [group.apiId, group.id])) }
            : {}),
        })),
        ...(session.snapshot.taxonomies
          ? {
              taxonomyIds: Object.fromEntries(
                session.snapshot.taxonomies.map((taxonomy) => [taxonomy.apiId, taxonomy.id]),
              ),
            }
          : {}),
      }),
    }),
  },
  {
    name: "list_terms",
    description:
      "Every term of a taxonomy, flat: id, apiId, name, translated names, parentId and position among its siblings. Use it when get_schema's `taxonomies` says `truncated`.",
    permission: "content:read",
    inputSchema: {
      type: "object",
      properties: {
        taxonomy: { type: "string", description: "The taxonomy's apiId, as get_schema lists it." },
      },
      required: ["taxonomy"],
    },
    run: async (session, args) =>
      session.ctx.runQuery(internal.management.taxonomyTerms, {
        token: session.token,
        taxonomy: text(args.taxonomy) ?? "",
      }),
  },
  {
    name: "find_entries",
    description:
      'Lists entries of a model. `where` takes the GraphQL API\'s filter keys, e.g. {"title_contains_i": "launch"}, {"rating_gte": 4} or {"_search": "launch party"}; equality, range filters and orderBy need filterable fields.',
    permission: "content:read",
    inputSchema: {
      type: "object",
      properties: {
        model: modelArg,
        where: { type: "object", description: "Filter, with keys like field_contains." },
        orderBy: { type: "string", description: "<field>_ASC or <field>_DESC." },
        first: { type: "number", description: "Page size, at most 100." },
        skip: { type: "number" },
        stage: {
          type: "string",
          description: "DRAFT, PUBLISHED or a custom stage; the token's default otherwise.",
        },
        locale: localeArg,
        select: { type: "array", items: { type: "string" }, description: "Fields to return." },
        populate: { type: "number", description: "Expand references and assets 0–2 levels." },
      },
      required: ["model"],
    },
    run: async (session, args) =>
      session.ctx.runQuery(internal.rest.read, {
        token: session.token,
        path: { collection: collectionOf(modelOf(session, args)) },
        params: readParams(args),
      }),
  },
  {
    name: "get_entry",
    description: "Reads one entry, or a singleton's entry.",
    permission: "content:read",
    inputSchema: {
      type: "object",
      properties: {
        model: modelArg,
        id: idArg,
        stage: { type: "string" },
        locale: localeArg,
        populate: { type: "number" },
      },
      required: ["model"],
    },
    run: async (session, args) => {
      const model = modelOf(session, args);
      const id = text(args.id);
      return session.ctx.runQuery(internal.rest.read, {
        token: session.token,
        path: { collection: collectionOf(model), ...(id ? { id } : {}) },
        params: readParams(args),
      });
    },
  },
  {
    name: "create_entry",
    description:
      "Creates a draft entry from field values by apiId. References and assets take ids; rich text takes ProseMirror JSON; components take {id?, component, data}. A singleton's entry is created or changed.",
    permission: "content:create",
    inputSchema: {
      type: "object",
      properties: { model: modelArg, data: { type: "object" }, locale: localeArg },
      required: ["model", "data"],
    },
    run: async (session, args) => {
      const model = modelOf(session, args);
      const method = model.kind === "singleton" ? "PUT" : "POST";
      return write(
        session,
        method,
        { collection: collectionOf(model) },
        localeParams(args),
        args.data,
      );
    },
  },
  {
    name: "update_entry",
    description:
      "Changes an entry's draft: fields left out keep their value, null clears one. Send component items with the id get_entry returned, so their values in other locales stay attached.",
    permission: "content:update",
    inputSchema: {
      type: "object",
      properties: { model: modelArg, id: idArg, data: { type: "object" }, locale: localeArg },
      required: ["model", "data"],
    },
    run: async (session, args) => {
      const path = entryPath(session, args);
      return write(session, path.id ? "PATCH" : "PUT", path, localeParams(args), args.data);
    },
  },
  {
    name: "publish_entry",
    description:
      "Publishes an entry's draft to PUBLISHED, or the stage `to` names, in every locale or the ones given.",
    permission: "content:publish",
    inputSchema: {
      type: "object",
      properties: {
        model: modelArg,
        id: idArg,
        locales: { type: "array", items: { type: "string" } },
        to: { type: "string", description: "The stage to publish to; PUBLISHED by default." },
      },
      required: ["model"],
    },
    run: async (session, args) =>
      write(
        session,
        "POST",
        entryPath(session, args, "publish"),
        {},
        {
          ...(Array.isArray(args.locales) ? { locales: args.locales } : {}),
          ...(text(args.to) ? { to: args.to } : {}),
        },
      ),
  },
  {
    name: "unpublish_entry",
    description:
      "Takes an entry out of PUBLISHED, or the stage `from` names, in every locale or the ones given.",
    permission: "content:publish",
    inputSchema: {
      type: "object",
      properties: {
        model: modelArg,
        id: idArg,
        locales: { type: "array", items: { type: "string" } },
        from: { type: "string", description: "The stage to take it out of; PUBLISHED by default." },
      },
      required: ["model"],
    },
    run: async (session, args) =>
      write(
        session,
        "POST",
        entryPath(session, args, "unpublish"),
        {},
        {
          ...(Array.isArray(args.locales) ? { locales: args.locales } : {}),
          ...(text(args.from) ? { from: args.from } : {}),
        },
      ),
  },
  {
    name: "move_entry_step",
    description:
      "Moves an entry to a step of its model's review workflow (by the step's API ID, e.g. IN_REVIEW), with an optional comment. Steps that publish publish the draft in the same move; it fails if the move isn't allowed or the draft can't be published.",
    permission: "content:update",
    inputSchema: {
      type: "object",
      properties: {
        model: modelArg,
        id: idArg,
        step: { type: "string", description: "The target step's API ID." },
        comment: { type: "string", description: "Why, shown in the entry's workflow history." },
      },
      required: ["model", "step"],
    },
    run: async (session, args) =>
      write(
        session,
        "POST",
        entryPath(session, args, "transition"),
        {},
        {
          step: text(args.step) ?? "",
          ...(text(args.comment) ? { comment: args.comment } : {}),
        },
      ),
  },
  {
    name: "delete_entry",
    description: "Deletes an entry with its drafts, published versions and every locale.",
    permission: "content:delete",
    inputSchema: {
      type: "object",
      properties: { model: modelArg, id: idArg },
      required: ["model"],
    },
    run: async (session, args) => write(session, "DELETE", entryPath(session, args), {}),
  },
  {
    name: "propose_schema_change",
    description:
      "Proposes schema ops (createModel, addField, updateField, createTaxonomy, …, as Tessera's changeset ops, using ids from get_schema and new ids like fld_xxxxxxxxxxxx or tax_xxxxxxxxxxxx) as a draft changeset. A taxonomy field needs `config.taxonomyId` and `filterable: true`; a model's `hierarchical: true` gives its entries parents. A person reviews and applies it in the Studio; nothing changes until then.",
    permission: "schema:write",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "What the change is for." },
        ops: { type: "array", items: { type: "object" } },
      },
      required: ["title", "ops"],
    },
    run: async (session, args) => {
      if (!validate(v.array(schemaOpV), args.ops)) {
        throw new ToolError("`ops` must be Tessera schema ops; get_schema shows the ids to use.");
      }
      const ops: SchemaOp[] = args.ops;
      return session.ctx.runMutation(internal.management.proposeSchema, {
        token: session.token,
        title: text(args.title) ?? "Proposed by an agent",
        ops,
      });
    },
  },
];

const result = (id: Message["id"], value: unknown) => ({ jsonrpc: "2.0", id, result: value });
const failure = (id: Message["id"], code: number, message: string) => ({
  jsonrpc: "2.0",
  id,
  error: { code, message },
});

async function handle(
  open: () => Promise<Session | { status: number; body: string }>,
  message: Message,
) {
  const { id, method } = message;
  const params: Json =
    typeof message.params === "object" && message.params !== null
      ? Object.fromEntries(Object.entries(message.params))
      : {};
  if (message.jsonrpc !== "2.0" || typeof method !== "string") {
    return failure(id ?? null, -32600, "Invalid request");
  }
  switch (method) {
    case "initialize": {
      const asked = text(params.protocolVersion);
      return result(id, {
        protocolVersion:
          asked && SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions:
          "Tessera CMS content for one environment. Call get_schema first; entries are named by model apiId. Writes go to drafts; publishing and schema changes follow the token's permissions, and schema changes are proposals a person applies.",
      });
    }
    case "ping":
      return result(id, {});
    case "tools/list": {
      const session = await open();
      if ("status" in session) return failure(id, -32001, JSON.parse(session.body).error.message);
      // Stage arguments list the environment's stages this token may use, custom ones included.
      const published = session.stages.filter((stage) => stage !== DRAFT_STAGE);
      const stageChoices: Record<string, readonly string[]> = {
        stage: session.stages,
        to: published,
        from: published,
      };
      return result(id, {
        tools: TOOLS.filter((tool) => session.permissions.includes(tool.permission)).map(
          ({ name, description, inputSchema }) => {
            const { properties } = inputSchema;
            return {
              name,
              description,
              inputSchema: {
                ...inputSchema,
                properties: Object.fromEntries(
                  Object.entries(properties).map(([key, schema]) => {
                    const choices = stageChoices[key];
                    return [key, choices ? { ...schema, enum: choices } : schema];
                  }),
                ),
              },
            };
          },
        ),
      });
    }
    case "tools/call": {
      const session = await open();
      if ("status" in session) return failure(id, -32001, JSON.parse(session.body).error.message);
      const tool = TOOLS.find((candidate) => candidate.name === params.name);
      if (!tool || !session.permissions.includes(tool.permission)) {
        return failure(id, -32602, `Unknown tool "${String(params.name)}"`);
      }
      const args: Json =
        typeof params.arguments === "object" && params.arguments !== null
          ? Object.fromEntries(Object.entries(params.arguments))
          : {};
      try {
        const response = await tool.run(session, args);
        return result(id, {
          content: [{ type: "text", text: response.body || "Done." }],
          isError: response.status >= 400,
        });
      } catch (cause) {
        if (!(cause instanceof ToolError)) throw cause;
        return result(id, { content: [{ type: "text", text: cause.message }], isError: true });
      }
    }
    default:
      return failure(id, -32601, `Method not found: ${method}`);
  }
}

/** Answers one HTTP request to `/mcp`: a message or a batch, given a valid token. */
export async function handleMcp(ctx: ActionCtx, token: string, body: unknown) {
  let session: Promise<Session | { status: number; body: string }> | undefined;
  // The token and schema load once per request, and only when a message needs them.
  const open = () => {
    session ??= ctx
      .runQuery(internal.management.context, { token })
      .then((context) => ("status" in context ? context : { ctx, token, ...context }));
    return session;
  };
  const messages: unknown[] = Array.isArray(body) ? body : [body];
  const replies = [];
  for (const raw of messages) {
    if (typeof raw !== "object" || raw === null) {
      replies.push(failure(null, -32600, "Invalid request"));
      continue;
    }
    const message: Message = raw;
    // Notifications (no id) get no reply.
    const reply = await handle(open, message);
    if (message.id !== undefined) replies.push(reply);
  }
  if (replies.length === 0) return null;
  return Array.isArray(body) ? replies : replies[0];
}
