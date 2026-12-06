import type { Id } from "~/lib/convex";

/** How many recently opened entries the command menu remembers per environment. */
const RECENT_LIMIT = 8;

const keyOf = (environmentId: string) => `tessera:recent:${environmentId}`;

/** Entries opened on this device in an environment, most recent first. */
export function recentEntries(environmentId: string): Id<"entries">[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(keyOf(environmentId)) ?? "[]");
    return Array.isArray(stored)
      ? stored.filter((id): id is Id<"entries"> => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

export function rememberEntry(environmentId: string, entryId: Id<"entries">): void {
  const next = [entryId, ...recentEntries(environmentId).filter((id) => id !== entryId)];
  localStorage.setItem(keyOf(environmentId), JSON.stringify(next.slice(0, RECENT_LIMIT)));
}
