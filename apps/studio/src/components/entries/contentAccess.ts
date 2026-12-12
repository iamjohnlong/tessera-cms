import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera-cms/convex-solid";
import { type FieldAccessLevel, isInverseField, type ModelDef } from "@tessera-cms/core";
import { type Accessor, createContext, createMemo } from "solid-js";
import { api, type Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

/**
 * What the member's content rules and field access (docs/PERMISSIONS.md) let them do in the
 * entry editor, so it hides and disables what the server would refuse. Until the answer is in,
 * everything is allowed: the server checks every write anyway.
 */
export function useContentAccess(
  model: Accessor<ModelDef>,
  entryId: Accessor<Id<"entries"> | null>,
  locale: Accessor<string>,
) {
  const workspace = useWorkspace();
  const forModel = useQuery(() =>
    convexQuery(api.contentAccess.forModel, {
      environmentId: workspace().environment._id,
      modelApiId: model().apiId,
    }),
  );
  const forEntry = useQuery(() => {
    const id = entryId();
    return convexQuery(api.contentAccess.forEntry, id ? { entryId: id, locale: locale() } : "skip");
  });
  const entry = () => (entryId() && forEntry.isSuccess ? forEntry.data : undefined);
  return {
    /** A field's limit for the member: hidden, read-only, or undefined when unlimited. */
    field: (apiId: string): FieldAccessLevel | undefined =>
      (entry()?.fields ?? (forModel.isSuccess ? forModel.data.fields : {}))[apiId],
    /** Whether the member may edit the entry's draft in this locale. */
    canUpdate: () => entry()?.update ?? true,
    canDelete: () => entry()?.delete ?? true,
    canUnpublish: (stage: string) => entry()?.unpublish.includes(stage) ?? true,
    /** `stages` without those the rules keep the member from publishing this entry to. */
    publishable:
      <Stage extends { apiId: string }>(stages: Accessor<Stage[] | undefined>) =>
      () => {
        const allowed = entry()?.publish;
        return allowed ? stages()?.filter((stage) => allowed.includes(stage.apiId)) : stages();
      },
  };
}

/**
 * Whether a field of the open entry can't be edited (by apiId): read-only for the member, or
 * the whole entry locked in this locale. Widgets that aren't form controls, like the rich text
 * editor, read it; form controls are disabled by their fieldset.
 */
export const LockedFields = createContext<((apiId: string) => boolean) | null>(null);

/**
 * `model` without the fields hidden from the member, for lists: the content table's columns,
 * filters and sort options come from it. The model itself until the answer is in.
 */
export function useVisibleModel(
  model: Accessor<ModelDef | undefined>,
): Accessor<ModelDef | undefined> {
  const workspace = useWorkspace();
  const access = useQuery(() => {
    const current = model();
    return convexQuery(
      api.contentAccess.forModel,
      current ? { environmentId: workspace().environment._id, modelApiId: current.apiId } : "skip",
    );
  });
  return createMemo(() => {
    const current = model();
    const fields = access.isSuccess ? access.data.fields : {};
    if (!current) return current;
    // Two-way references: an inverse field has no value of its own to list, filter or sort by.
    const kept = current.fields.filter(
      (field) => fields[field.apiId] !== "hidden" && !isInverseField(field),
    );
    return kept.length === current.fields.length ? current : { ...current, fields: kept };
  });
}
