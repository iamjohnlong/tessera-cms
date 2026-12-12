import type { FieldDef, ModelDef, SchemaSnapshot } from "@tessera-cms/core";
import { v } from "convex/values";
import { type GraphQLSchema, isObjectType, printSchema } from "graphql";
import type { Doc } from "./_generated/dataModel";
import { internalQuery, type QueryCtx } from "./_generated/server";
import { authenticateToken } from "./lib/apiTokens";
import { type ContentGuard, contentGuard } from "./lib/contentRules";
import { tokenEnvironment } from "./lib/environments";
import { buildContentSchema } from "./lib/graphqlSchema";
import {
  type PublicModels,
  type PublicTarget,
  publicReader,
  publicStages,
  publicTargetV,
} from "./lib/publicAccess";
import { collectionOf } from "./lib/restApi";
import { loadSnapshot } from "./lib/snapshot";

/**
 * Agent-facing descriptions of the Content API (API-12): `GET /graphql/schema.graphql` (the SDL
 * of the environment's GraphQL schema) and `GET /llms.txt` (a Markdown guide to the content API
 * for that schema). Both see what the caller sees: a token's environment and stages (without
 * fields its role hides), or without a token only the public models.
 */

const responseV = v.object({ status: v.number(), body: v.string(), contentType: v.string() });
type Response = { status: number; body: string; contentType: string };

const errorResponse = (status: number, code: string, message: string): Response => ({
  status,
  body: JSON.stringify({ error: { code, message } }),
  contentType: "application/json",
});

interface Reader {
  environment: Doc<"environments">;
  snapshot: SchemaSnapshot;
  /** The GraphQL schema the caller queries. */
  schema: GraphQLSchema;
  stages: readonly string[];
  defaultStage: string;
  publicModels?: PublicModels;
  guard?: ContentGuard;
}

/** The caller's view: its token's, or without one the public principal `target` names. */
async function readerOf(
  ctx: QueryCtx,
  secret: string | undefined,
  target: PublicTarget | undefined,
): Promise<Reader | Response> {
  if (secret) {
    const token = await authenticateToken(ctx, secret);
    if (!token) return errorResponse(401, "UNAUTHENTICATED", "Invalid or expired API token");
    if (!token.permissions.includes("content:read")) {
      return errorResponse(403, "FORBIDDEN", "This token can't read content");
    }
    const environment = await tokenEnvironment(ctx, token);
    if (!environment) return errorResponse(404, "NOT_FOUND", "Environment not found");
    const snapshot = await loadSnapshot(ctx, environment._id);
    const guard = await contentGuard(ctx, {
      environment,
      principal: { kind: "token", tokenId: token._id },
      snapshot,
    });
    return {
      environment,
      snapshot,
      schema: buildContentSchema(environment, snapshot),
      stages: token.stages,
      defaultStage: token.defaultStage ?? "PUBLISHED",
      guard,
    };
  }
  const reader = target ? await publicReader(ctx, target) : null;
  if (!reader) {
    return errorResponse(
      401,
      "UNAUTHENTICATED",
      "Send an API token as `Authorization: Bearer <token>`, or name a project with public models",
    );
  }
  const snapshot = await loadSnapshot(ctx, reader.environment._id);
  const stages = publicStages(reader.models);
  return {
    environment: reader.environment,
    snapshot,
    schema: buildContentSchema(reader.environment, snapshot, reader.models),
    stages,
    defaultStage: stages.includes("PUBLISHED") ? "PUBLISHED" : (stages[0] ?? "PUBLISHED"),
    publicModels: reader.models,
  };
}

const callerArgs = { token: v.optional(v.string()), target: v.optional(publicTargetV) };

/** `GET /graphql/schema.graphql`: the GraphQL schema the caller would query, as SDL. */
export const sdl = internalQuery({
  args: callerArgs,
  returns: responseV,
  handler: async (ctx, { token, target }) => {
    const reader = await readerOf(ctx, token, target);
    if ("status" in reader) return reader;
    return {
      status: 200,
      body: printSchema(reader.schema),
      contentType: "text/plain; charset=utf-8",
    };
  },
});

/** `GET /llms.txt`: a Markdown guide to the content API of the caller's environment. */
export const llms = internalQuery({
  args: { ...callerArgs, baseUrl: v.string() },
  returns: responseV,
  handler: async (ctx, { token, target, baseUrl }) => {
    const reader = await readerOf(ctx, token, target);
    if ("status" in reader) return reader;
    const project = await ctx.db.get(reader.environment.projectId);
    return {
      status: 200,
      body: llmsText(reader, project, baseUrl),
      contentType: "text/markdown; charset=utf-8",
    };
  },
});

/** Field types an example query can select without a sub-selection. */
const SCALAR_TYPES: Record<string, true> = {
  string: true,
  text: true,
  slug: true,
  email: true,
  url: true,
  int: true,
  float: true,
  boolean: true,
  date: true,
  datetime: true,
  enum: true,
};

/** A field the caller sees, with its GraphQL type as the schema prints it. */
interface VisibleField {
  field: FieldDef;
  type: string;
}

/** The guide itself; field types come from the GraphQL schema, so they match the API. */
function llmsText(reader: Reader, project: Doc<"projects"> | null, baseUrl: string): string {
  const { environment, snapshot, schema, publicModels, guard } = reader;
  const slug = project?.slug ?? "";
  const lowerFirst = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);
  const publicQuery = publicModels
    ? `?project=${encodeURIComponent(slug)}&environment=${encodeURIComponent(environment.apiId)}`
    : "";
  const models = snapshot.models.filter(
    (model) => model.kind !== "component" && (!publicModels || model.apiId in publicModels),
  );
  // Components the schema has: the ones the visible models reach.
  const components = snapshot.models.filter(
    (model) => model.kind === "component" && schema.getType(model.apiId),
  );
  /** The model's fields the caller sees, with their GraphQL types. */
  const visibleFields = (model: ModelDef): VisibleField[] => {
    const type = schema.getType(model.apiId);
    const graphqlFields = isObjectType(type) ? type.getFields() : {};
    const hidden = guard?.fields(model.id) ?? {};
    return model.fields.flatMap((field) => {
      const graphqlField = graphqlFields[field.apiId];
      return graphqlField && hidden[field.apiId] !== "hidden"
        ? [{ field, type: String(graphqlField.type) }]
        : [];
    });
  };
  const fieldLines = (fields: VisibleField[]) =>
    fields.map(({ field, type }) => {
      const notes = [
        field.required && "required to publish",
        field.unique && "unique",
        field.localized &&
          (field.type === "component" ? "localized: its own items per locale" : "localized"),
        field.filterable && "filterable and sortable",
        field.searchable && "searchable",
      ].filter(Boolean);
      return `- \`${field.apiId}\`: \`${type}\`${notes.length > 0 ? ` (${notes.join(", ")})` : ""}.${field.description ? ` ${field.description}` : ""}`;
    });

  const lines: string[] = [
    `# ${project?.name ?? slug}: ${environment.displayName} content API`,
    "",
    `> Content of the Tessera project "${slug}", environment "${environment.apiId}", served over GraphQL and REST. This guide lists the models ${publicModels ? "anyone" : "your token"} can read, with their fields and example requests.`,
    "",
    "## Access",
    "",
    publicModels
      ? `- No token needed: name the project and environment with \`${publicQuery}\` on every request. Reads only.`
      : "- Send the API token on every request: `Authorization: Bearer <token>`.",
    `- GraphQL: \`POST ${baseUrl}/graphql${publicQuery}\` with \`{"query": "…", "variables": {…}}\`, or \`GET\` with \`query\` and \`variables\` URL parameters.`,
    `- REST: \`GET ${baseUrl}/rest/v1/<collection>${publicQuery}\`. OpenAPI document: ${baseUrl}/rest/v1/openapi.json${publicQuery}`,
    `- GraphQL schema (SDL): ${baseUrl}/graphql/schema.graphql${publicQuery}`,
    ...(publicModels
      ? []
      : [
          `- Change feed: \`GET ${baseUrl}/rest/v1/changes?since=<cursor>\` lists created, updated, published, unpublished and deleted entries in order; pass the returned \`cursor\` as \`since\` next time.`,
        ]),
    `- Stages you can read: ${reader.stages.map((stage) => `\`${stage}\``).join(", ")}. Requests read \`${reader.defaultStage}\` unless they pass \`stage\`.`,
    `- Locales: ${environment.locales
      .map(
        (locale) =>
          `\`${locale.code}\`${locale.code === environment.defaultLocale ? " (default)" : ""}${locale.fallbacks.length > 0 ? ` (falls back to ${locale.fallbacks.join(", ")})` : ""}`,
      )
      .join(
        ", ",
      )}. Pass \`locales: [de, en]\` (GraphQL) or \`locale=de,en\` (REST) for a fallback chain.`,
    "- Lists take `first` (25 by default, at most 100), `skip`, `orderBy: <field>_ASC` or `_DESC`, and `where` filters on filterable fields (e.g. `title_starts_with`, `rating_gt`, `slug_in`).",
    "",
    "## Models",
    "",
  ];
  if (models.length === 0) lines.push("No models to read.", "");
  for (const model of models) {
    const fields = visibleFields(model);
    const selection = [
      "id",
      ...fields
        .filter(({ field }) => SCALAR_TYPES[field.type])
        .slice(0, 3)
        .map(({ field }) => field.apiId),
    ].join(" ");
    const collection = collectionOf(model);
    lines.push(
      `### ${model.displayName} (\`${model.apiId}\`${model.kind === "singleton" ? ", singleton" : ""})`,
      "",
      ...(model.description ? [model.description, ""] : []),
      ...fieldLines(fields),
      "",
      "```graphql",
      model.kind === "singleton"
        ? `{ ${lowerFirst(model.apiId)} { ${selection} } }`
        : `{ ${lowerFirst(model.pluralApiId)}(first: 10, orderBy: updatedAt_DESC) { ${selection} } }`,
      "```",
      "",
      model.kind === "singleton"
        ? `REST: \`GET ${baseUrl}/rest/v1/${collection}${publicQuery}\`.`
        : `REST: \`GET ${baseUrl}/rest/v1/${collection}${publicQuery}\`, one entry: \`GET ${baseUrl}/rest/v1/${collection}/<id>${publicQuery}\`.`,
      "",
    );
  }
  if (components.length > 0) {
    lines.push(
      "## Components",
      "",
      "Field groups embedded in entries, as `{ id, component, data }` items: `id` is the item's stable id, the same in every locale (send it back when writing). A component field marked localized has its own items per locale; otherwise the items are shared by every locale and their localized fields are translated per item, falling back like top-level fields.",
      "",
    );
    for (const component of components) {
      lines.push(
        `### ${component.displayName} (\`${component.apiId}\`)`,
        "",
        ...fieldLines(visibleFields(component)),
        "",
      );
    }
  }
  const enumerations = snapshot.enumerations.filter((enumeration) =>
    schema.getType(enumeration.apiId),
  );
  if (enumerations.length > 0) {
    lines.push("## Enumerations", "");
    for (const enumeration of enumerations) {
      lines.push(
        `- \`${enumeration.apiId}\`: ${enumeration.values.map((value) => `\`${value.apiId}\``).join(", ")}`,
      );
    }
    lines.push("");
  }
  lines.push(
    "## Errors",
    "",
    "GraphQL errors carry `extensions.code`; REST answers `{ error: { code, message } }` with the HTTP status. Common codes: `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_FAILED`, `RATE_LIMITED` (retry after the `Retry-After` header) and `PERSISTED_QUERY_REQUIRED` (the environment runs only registered queries).",
    "",
  );
  return lines.join("\n");
}
