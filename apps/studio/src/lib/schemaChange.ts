import { useConvexMutation } from "@tessera-cms/convex-solid";
import type { SchemaOp } from "@tessera-cms/core";
import { api, type Id } from "./convex";

/**
 * Proposes a changeset from the UI and applies it at once. Destructive changes must already be
 * confirmed by the user; their content clean-up then runs in the background.
 */
export function useSchemaChange() {
  const propose = useConvexMutation(api.changesets.propose);
  const apply = useConvexMutation(api.changesets.apply);
  return async (
    environmentId: Id<"environments">,
    title: string,
    ops: SchemaOp[],
    options: { confirmDestructive?: boolean } = {},
  ) => {
    const changesetId = await propose({ environmentId, title, source: "ui", ops });
    return await apply({ changesetId, confirmDestructive: options.confirmDestructive ?? false });
  };
}

/** Messages of an INVALID_SCHEMA error, for display in the dialog that caused it. */
export function schemaIssueMessages(details: unknown): string[] {
  if (!Array.isArray(details)) return [];
  return details.flatMap((issue) =>
    typeof issue === "object" && issue !== null && "message" in issue
      ? [String(issue.message)]
      : [],
  );
}
