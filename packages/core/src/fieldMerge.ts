import { isDeepEqual } from "./diff";

/**
 * Field-level merging for an entry edited by several people at once (docs/COLLABORATION.md).
 * Values are keyed by field apiId. `base` is what the server held when this client last
 * loaded, saved or merged; `local` is what the client shows; `remote` is what the server holds.
 */

/** The fields `local` changed since `base`: all an autosave sends, so others' fields survive. */
export function fieldPatch(
  base: Record<string, unknown>,
  local: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(local).filter(([key, value]) => !isDeepEqual(value, base[key])),
  );
}

export interface FieldMerge {
  /** Remote changes to show: fields the local user hasn't changed and isn't in. */
  apply: Record<string, unknown>;
  /**
   * Fields both sides changed differently. The local value stays and the next save writes it
   * over the remote one: last write wins.
   */
  conflicts: string[];
  /** The new base: the remote value of every field merged or in conflict. */
  base: Record<string, unknown>;
}

/**
 * Merges a remote draft into the client's: a field changed remotely is applied unless the local
 * user changed it too (a conflict) or `editing` it (deferred: it applies once they leave it,
 * as its base stays behind). `pending` holds a save on its way: a draft read before it landed
 * still shows the old values, and one after it shows the saved ones; neither is a change.
 */
export function mergeRemoteFields(args: {
  base: Record<string, unknown>;
  local: Record<string, unknown>;
  remote: Record<string, unknown>;
  editing: (key: string) => boolean;
  pending?: Record<string, unknown>;
}): FieldMerge {
  const { local, remote, pending = {} } = args;
  const base = { ...args.base };
  const apply: Record<string, unknown> = {};
  const conflicts: string[] = [];
  for (const key of new Set([...Object.keys(remote), ...Object.keys(args.base)])) {
    if (isDeepEqual(remote[key], base[key])) continue;
    if (key in pending && isDeepEqual(remote[key], pending[key])) {
      base[key] = remote[key];
      continue;
    }
    if (isDeepEqual(local[key], base[key])) {
      if (args.editing(key)) continue;
      apply[key] = remote[key];
    } else if (!isDeepEqual(local[key], remote[key])) {
      conflicts.push(key);
    }
    base[key] = remote[key];
  }
  return { apply, conflicts, base };
}
