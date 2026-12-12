import {
  type ApiData,
  type BrandKit,
  brandInstructions,
  createBrandLinter,
  EMPTY_BRAND_KIT,
  lintEntry,
  type ModelDef,
  type SchemaSnapshot,
} from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/**
 * The environment's brand kit (WF-06, packages/core/src/brandKit.ts): AI features put it in
 * their instructions through `brandInstructionsFor`, and publishing refuses banned terms when the
 * kit says so (`bannedTermIssues`, collected with every other publish problem by
 * lib/entryWrites.ts and lib/variants.ts).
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

/** One locale's merged draft (by apiId) to check against the kit's banned terms. */
interface BannedTermsCheck {
  environmentId: Id<"environments">;
  model: ModelDef;
  snapshot: SchemaSnapshot;
  locale: string;
  data: ApiData;
}

/**
 * The banned terms `data` uses, one validation issue per term on its field, when the kit blocks
 * publishing on them; `[]` otherwise.
 */
export async function bannedTermIssues(
  ctx: Pick<QueryCtx, "db">,
  args: BannedTermsCheck,
): Promise<{ path: string; code: "bannedTerm"; message: string }[]> {
  const kit = await loadBrandKit(ctx, args.environmentId);
  if (!kit.blockPublishOnBannedTerms) return [];
  const linter = createBrandLinter(kit, args.locale).bannedOnly;
  return lintEntry(args.model, args.snapshot, args.data, linter).map((issue) => ({
    path: issue.path,
    code: "bannedTerm",
    message: issue.message,
  }));
}
