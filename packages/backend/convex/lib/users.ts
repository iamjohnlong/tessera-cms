import { components } from "../_generated/api";
import type { QueryCtx } from "../_generated/server";

/** Usernames of `userIds`, each looked up once; null for users without one. */
export async function usernamesOf(
  ctx: QueryCtx,
  userIds: Iterable<string>,
): Promise<Map<string, string | null>> {
  const unique = [...new Set(userIds)];
  const names = await Promise.all(
    unique.map((userId) => ctx.runQuery(components.authUsername.public.getUsername, { userId })),
  );
  return new Map(unique.map((userId, index) => [userId, names[index] ?? null]));
}
