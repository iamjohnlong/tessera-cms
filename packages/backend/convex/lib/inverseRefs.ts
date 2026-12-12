import {
  type FieldDef,
  type ModelDef,
  pairsOfOwner,
  type ReferencePair,
  type SchemaSnapshot,
} from "@tessera-cms/core";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * Two-way references (MOD-06, docs/SCHEMA.md): reading the inverse side. An inverse field
 * stores nothing. Its value in a stage is the entries whose owning field points at the entry
 * there, read from the owning documents' reference rows (`entryReferences.by_to_field`), so
 * the two sides can't disagree. References aren't localized, so the value is the same in
 * every locale of the stage.
 */

/** The most reference rows one read of an inverse field takes. */
export const INVERSE_ROW_LIMIT = 1000;
const DRAFT = "DRAFT";

export interface InverseOwners {
  /** The owning entries, the one whose document in the stage was written last first. */
  ids: Id<"entries">[];
  /** Whether more owning entries point at the entry than `ids` holds. */
  more: boolean;
}

/**
 * The entries of `pair`'s owning model whose owning field points at `entryId` in `stage`: what
 * the inverse field reads there. A single inverse field shows the first of them.
 */
export async function inverseOwners(
  ctx: QueryCtx | MutationCtx,
  args: {
    entryId: Id<"entries">;
    stage: string;
    pair: ReferencePair;
    limit?: number | undefined;
  },
): Promise<InverseOwners> {
  const { entryId, stage, pair } = args;
  const limit = Math.min(args.limit ?? INVERSE_ROW_LIMIT, INVERSE_ROW_LIMIT);
  const rows = ctx.db
    .query("entryReferences")
    .withIndex("by_to_field", (q) =>
      q.eq("toEntryId", entryId).eq("stage", stage).eq("fieldId", pair.owner.id),
    )
    .order("desc");
  const ids: Id<"entries">[] = [];
  const seen = new Set<string>();
  let read = 0;
  for await (const row of rows) {
    // A list can hold an entry twice: one row each.
    if (row.fromModelId !== pair.ownerModel.id || seen.has(row.fromEntryId)) continue;
    if (ids.length === limit || ++read > INVERSE_ROW_LIMIT) return { ids, more: true };
    seen.add(row.fromEntryId);
    ids.push(row.fromEntryId);
  }
  return { ids, more: false };
}

/** The reference fields of `model` that have an inverse field somewhere. */
export function pairedOwnerFields(snapshot: SchemaSnapshot, model: ModelDef): FieldDef[] {
  return model.fields.filter(
    (field) =>
      field.type === "reference" &&
      !field.config?.inverseOf &&
      pairsOfOwner(snapshot, model.id, field.id).length > 0,
  );
}

/**
 * The entries `entryId`'s paired reference fields point at in cached stages (every stage but
 * DRAFT), or in `stage` alone: the entries whose inverse fields show it there.
 */
export async function pairedTargets(
  ctx: QueryCtx | MutationCtx,
  args: {
    snapshot: SchemaSnapshot;
    model: ModelDef;
    entryId: Id<"entries">;
    stage: string | null;
  },
): Promise<Id<"entries">[]> {
  const { entryId, stage } = args;
  if (stage === DRAFT) return [];
  const fields = new Set(pairedOwnerFields(args.snapshot, args.model).map((field) => field.id));
  if (fields.size === 0) return [];
  const rows = await ctx.db
    .query("entryReferences")
    .withIndex("by_from", (q) =>
      stage === null
        ? q.eq("fromEntryId", entryId)
        : q.eq("fromEntryId", entryId).eq("stage", stage),
    )
    .collect();
  return [
    ...new Set(
      rows
        .filter((row) => row.stage !== DRAFT && fields.has(row.fieldId))
        .map((row) => row.toEntryId),
    ),
  ];
}

/** The entries in one of `before` and `after` only: whose inverse fields a write changed. */
export function changedTargets(
  before: readonly Id<"entries">[],
  after: readonly Id<"entries">[],
): Id<"entries">[] {
  return [
    ...before.filter((id) => !after.includes(id)),
    ...after.filter((id) => !before.includes(id)),
  ];
}
