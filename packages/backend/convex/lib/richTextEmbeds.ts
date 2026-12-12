import {
  assetRuleProblem,
  type EntryIssue,
  type FieldDef,
  type ModelDef,
  mimeAllowed,
  parseRichText,
  richTextAssetIds,
  richTextComponents,
} from "@tessera-cms/core";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { modelFromRow } from "./snapshot";

/**
 * Rich text embeds on write (docs/RICH-TEXT.md): validation (core validateEntry.ts) checks what a
 * document may embed; this checks what the embeds point at. Every embedded asset must be in the
 * environment's library with a file type the field allows (`allowedMimeTypes`) and pass its
 * asset rules (`assetRules`, FS-03); the items of embedded components go through `checkItem`
 * (the entry's own reference checks), with paths like `body.components[0].image`. Assets in
 * `before` (the field's value before the write) were checked already and pass.
 */
export async function richTextEmbedIssues(
  ctx: MutationCtx,
  field: FieldDef,
  value: unknown,
  environmentId: Id<"environments">,
  path: string,
  checkItem: (
    component: ModelDef,
    data: Record<string, unknown>,
    prefix: string,
  ) => Promise<EntryIssue[]>,
  before?: unknown,
): Promise<EntryIssue[]> {
  const issues: EntryIssue[] = [];
  const items = field.list && Array.isArray(value) ? value : [value];
  const components = new Map<string, ModelDef | null>();
  const unchanged = new Set(
    (field.list && Array.isArray(before) ? before : [before]).flatMap((item) => {
      const parsed = before === undefined || before === null ? null : parseRichText(item);
      return parsed && "document" in parsed ? richTextAssetIds(parsed.document) : [];
    }),
  );
  for (const [index, item] of items.entries()) {
    const parsed = parseRichText(item);
    if (!("document" in parsed)) continue;
    const at = field.list ? `${path}[${index}]` : path;
    for (const id of richTextAssetIds(parsed.document)) {
      if (unchanged.has(id)) continue;
      const assetId = ctx.db.normalizeId("assets", id);
      const asset = assetId ? await ctx.db.get(assetId) : null;
      if (!asset || asset.environmentId !== environmentId) {
        issues.push({
          path: at,
          code: "type",
          message: `${field.displayName} embeds an asset that isn't in this environment's library`,
        });
      } else if (!mimeAllowed(field.config?.allowedMimeTypes, asset.mimeType)) {
        issues.push({
          path: at,
          code: "type",
          message: `${field.displayName} doesn't take ${asset.mimeType} files`,
        });
      } else {
        const problem = assetRuleProblem(field.config?.assetRules, asset);
        if (problem) {
          issues.push({
            path: at,
            code: "assetRule",
            message: `${field.displayName}: ${asset.fileName} ${problem}`,
          });
        }
      }
    }
    for (const [position, embedded] of richTextComponents(parsed.document).entries()) {
      if (!components.has(embedded.component)) {
        const row = await ctx.db
          .query("models")
          .withIndex("by_env_apiId", (q) =>
            q.eq("environmentId", environmentId).eq("apiId", embedded.component),
          )
          .unique();
        components.set(embedded.component, row?.kind === "component" ? modelFromRow(row) : null);
      }
      const component = components.get(embedded.component);
      // Unknown components are a validation error already (validateEntry.ts).
      if (!component) continue;
      issues.push(...(await checkItem(component, embedded.data, `${at}.components[${position}].`)));
    }
  }
  return issues;
}
