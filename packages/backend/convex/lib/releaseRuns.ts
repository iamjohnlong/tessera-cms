import { indexValues, referencedEntryIds, type SchemaSnapshot } from "@tessera-cms/core";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { fieldLivesIn } from "./entryStore";
import { DRAFT } from "./entryWrites";

/**
 * How big a release's run is, so it runs in one transaction only when it surely fits. Convex
 * allows 16,000 document writes, 16 MiB written, 32,000 documents read and 16 MiB read per
 * transaction; a release may use three quarters of each. Each item is costed from its entry's
 * documents: a publish writes every copied document and its version, and replaces the
 * document's filter-index and reference rows (counted twice: the old rows go, the new come);
 * an unpublish deletes the documents and their rows. Every write also reads the schema, the
 * entry and its rows, and records an audit entry and the webhooks' deliveries.
 */

export const WRITE_BUDGET = 12_000;
export const BYTE_BUDGET = 12 * 1024 * 1024;
export const READ_BUDGET = 24_000;

/** Index and reference rows written for one document. */
const BYTES_PER_ROW = 256;

export interface RunCost {
  writes: number;
  bytesWritten: number;
  reads: number;
  bytesRead: number;
}

export const ZERO_COST: RunCost = { writes: 0, bytesWritten: 0, reads: 0, bytesRead: 0 };

export function addCost(a: RunCost, b: RunCost): RunCost {
  return {
    writes: a.writes + b.writes,
    bytesWritten: a.bytesWritten + b.bytesWritten,
    reads: a.reads + b.reads,
    bytesRead: a.bytesRead + b.bytesRead,
  };
}

/** Whether `cost`, scaled by `share` of the budget (1 for a whole release), fits one transaction. */
export function fits(cost: RunCost, share = 1): boolean {
  return (
    cost.writes <= WRITE_BUDGET * share &&
    cost.bytesWritten <= BYTE_BUDGET * share &&
    cost.reads <= READ_BUDGET * share &&
    cost.bytesRead <= BYTE_BUDGET * share
  );
}

/** What every item of a run shares: the schema it reads and the webhooks it notifies. */
export interface CostContext {
  snapshot: SchemaSnapshot;
  snapshotBytes: number;
  webhooks: number;
}

export async function costContext(
  ctx: QueryCtx | MutationCtx,
  environment: Doc<"environments">,
  snapshot: SchemaSnapshot,
): Promise<CostContext> {
  const webhooks = await ctx.db
    .query("webhooks")
    .withIndex("by_env", (q) => q.eq("environmentId", environment._id))
    .take(100);
  return {
    snapshot,
    snapshotBytes: JSON.stringify(snapshot).length,
    webhooks: webhooks.length,
  };
}

/** The estimated cost of one release item (an entry that no longer exists costs nothing). */
export async function itemCost(
  ctx: QueryCtx | MutationCtx,
  context: CostContext,
  item: Pick<Doc<"releaseItems">, "entryId" | "modelId" | "action" | "stage" | "locales">,
): Promise<RunCost> {
  const model = context.snapshot.models.find((candidate) => candidate.id === item.modelId);
  const source = item.action === "publish" ? DRAFT : item.stage;
  const docs = (
    await ctx.db
      .query("entryDocuments")
      .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", item.entryId).eq("stage", source))
      .collect()
  ).filter((doc) => doc.locale === "*" || !item.locales || item.locales.includes(doc.locale));
  // The entry, its audit entry, the item's status, and each webhook's delivery and job.
  let writes = 3 + context.webhooks * 2;
  let bytesWritten = 2048;
  let reads = 8 + (context.snapshot.models.length + context.snapshot.enumerations.length);
  let bytesRead = context.snapshotBytes + 4096;
  for (const doc of docs) {
    let rows = 0;
    for (const field of model?.fields ?? []) {
      if (!fieldLivesIn(field, doc.locale)) continue;
      const value = doc.data[field.id];
      if (field.filterable) rows += indexValues(field, value).length;
      rows += referencedEntryIds(field, value).length;
    }
    const size = JSON.stringify(doc.data).length;
    if (item.action === "publish") {
      // The copy and its version, and the target's old rows out and new rows in.
      writes += 2 + rows * 2;
      bytesWritten += size * 2 + rows * 2 * BYTES_PER_ROW;
      // The draft, the target's document and rows, and the unique-value lookups.
      reads += 3 + rows * 3;
      bytesRead += size * 2 + rows * 3 * BYTES_PER_ROW;
    } else {
      writes += 1 + rows;
      bytesWritten += rows * BYTES_PER_ROW;
      reads += 1 + rows;
      bytesRead += size + rows * BYTES_PER_ROW;
    }
  }
  return { writes, bytesWritten, reads, bytesRead };
}
