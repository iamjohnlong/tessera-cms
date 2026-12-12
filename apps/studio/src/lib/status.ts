import type { EntryStatus } from "@tessera-cms/ui";

/**
 * An entry's one status: never published is a draft; published with a draft whose content
 * differs from what's live (`changed`, from the server) is changed; otherwise published.
 */
export function entryStatus(entry: {
  documentInStages: readonly string[];
  changed: boolean;
}): EntryStatus {
  if (!entry.documentInStages.includes("PUBLISHED")) return "draft";
  return entry.changed ? "changed" : "published";
}
