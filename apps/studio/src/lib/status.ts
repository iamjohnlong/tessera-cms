import type { EntryStatus } from "@tessera/ui";

/**
 * An entry's one status from its stages and times: never published is a draft; published and
 * edited since (the draft is newer than the last publish) is changed; otherwise published.
 */
export function entryStatus(entry: {
  documentInStages: string[];
  updatedAt: number;
  publishedAt: number | null;
}): EntryStatus {
  if (!entry.documentInStages.includes("PUBLISHED")) return "draft";
  return entry.publishedAt !== null && entry.updatedAt > entry.publishedAt
    ? "changed"
    : "published";
}
