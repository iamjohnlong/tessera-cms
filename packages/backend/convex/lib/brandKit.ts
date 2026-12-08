import {
  type ApiData,
  type BrandKit,
  brandInstructions,
  createBrandLinter,
  EMPTY_BRAND_KIT,
  lintEntry,
  type ModelDef,
  type SchemaSnapshot,
} from "@tessera/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { failValidation } from "./errors";

/**
 * The environment's brand kit (WF-06, packages/core/src/brandKit.ts): AI features put it in
 * their instructions through `brandInstructionsFor`, and publishing refuses banned terms when the
 * kit says so (`assertNoBannedTerms`, called from lib/entryWrites.ts).
 */

/** The environment's brand kit; the empty kit until someone saves one. */
export async function loadBrandKit(
  ctx: Pick<QueryCtx, "db">,
  environmentId: Id<"environments">,
): Promise<BrandKit> {
  const row = await ctx.db
    .query("brandKits")
    .withIndex("by_environment", (q) => q.eq("environmentId", environmentId))
    .unique();
  if (!row) return EMPTY_BRAND_KIT;
  const { _id, _creationTime, projectId, environmentId: _environment, updatedBy, ...kit } = row;
  return kit;
}

/** The brand kit as model instructions for `locale` (the default locale when omitted). */
export async function brandInstructionsFor(
  ctx: Pick<QueryCtx, "db">,
  environment: Doc<"environments">,
  locale?: string,
): Promise<string> {
  return brandInstructions(
    await loadBrandKit(ctx, environment._id),
    locale ?? environment.defaultLocale,
  );
}

/**
 * Refuses to publish `data` (one locale's merged draft, by apiId) when the kit blocks publishing
 * on banned terms and the text uses one: a validation error per term, on its field.
 */
export async function assertNoBannedTerms(
  ctx: Pick<QueryCtx, "db">,
  args: {
    environmentId: Id<"environments">;
    model: ModelDef;
    snapshot: SchemaSnapshot;
    locale: string;
    data: ApiData;
  },
): Promise<void> {
  const kit = await loadBrandKit(ctx, args.environmentId);
  if (!kit.blockPublishOnBannedTerms) return;
  const linter = createBrandLinter(kit, args.locale).bannedOnly;
  const issues = lintEntry(args.model, args.snapshot, args.data, linter);
  if (issues.length === 0) return;
  failValidation(
    issues.map((issue) => ({ path: issue.path, code: "bannedTerm", message: issue.message })),
    { locale: args.locale },
  );
}
