import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { API_ID_PATTERN } from "@tessera/core";
import {
  Button,
  Card,
  EmptyState,
  FormDrawer,
  Icon,
  NumberField,
  TextAreaField,
  TextField,
  tableClasses,
} from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Loading, Show } from "solid-js";
import { api } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import {
  type Confirmation,
  ConfirmDialog,
  FormError,
  Mono,
  REVEAL_ON_HOVER,
  RowMenu,
  RowsSkeleton,
  SettingsSection,
  ViewOnlyBadge,
} from "./parts";

type Segment = FunctionReturnType<typeof api.segments.list>[number];

/**
 * Segments (PERS-01, docs/VARIANTS.md): the audiences entry variants target, and how many
 * variants an entry may have.
 */
export function SegmentsSection() {
  const workspace = useWorkspace();
  const canEdit = () => workspace().permissions.includes("settings:write");
  return (
    <SettingsSection
      id="segments"
      title="Segments"
      description="Audiences like VIP customers or students. Entries of models with variants get variants that target segments, and API reads that name a segment show its variant's values."
      actions={
        <Show when={canEdit()} fallback={<ViewOnlyBadge permission="settings:write" />}>
          <SegmentDrawer />
        </Show>
      }
    >
      <Card flush>
        <Loading fallback={<RowsSkeleton rows={3} />}>
          <SegmentsTable />
        </Loading>
      </Card>
      <Loading fallback={<Card title="Variants per entry">{null}</Card>}>
        <VariantLimitCard />
      </Loading>
    </SettingsSection>
  );
}

function SegmentsTable() {
  const workspace = useWorkspace();
  const segments = useQuery(() =>
    convexQuery(api.segments.list, { environmentId: workspace().environment._id }),
  );
  const remove = useConvexMutation(api.segments.remove);
  const confirm = createConfirm<Confirmation>();
  const canEdit = () => workspace().permissions.includes("settings:write");

  const onRemove = async (segment: Segment) => {
    const confirmed = await confirm({
      title: `Delete ${segment.name}?`,
      description: `Reads that ask for "${segment.apiId}" stop matching variants, and variants that target it keep only their other segments.`,
      action: "Delete segment",
    });
    if (!confirmed) return;
    try {
      await remove({ segmentId: segment.id });
      toast("Segment deleted", { description: segment.name });
    } catch (error) {
      toast("Couldn't delete the segment", { description: toAppError(error).message });
    }
  };

  return (
    <Show
      when={segments.data.length > 0}
      fallback={
        <EmptyState
          icon="users"
          title="No segments yet"
          description="Add a segment, then give entries variants for it."
        />
      }
    >
      <div class={tableClasses.scroller}>
        <table class={tableClasses.table} aria-label="Segments">
          <thead class={tableClasses.head}>
            <tr>
              <th class={tableClasses.headCell}>Segment</th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>API ID</th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Description</th>
              <th class={tableClasses.headCell}>
                <span class="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={segments.data} keyed={(segment) => segment.id}>
              {(segment) => (
                <tr class={tableClasses.row}>
                  <td class={`${tableClasses.cell} min-w-32 wrap-anywhere`}>
                    <div class="flex items-center gap-2.5">
                      <span class="flex size-7 shrink-0 items-center justify-center rounded-md border border-line bg-canvas text-muted">
                        <Icon name="users" class="size-3.5" />
                      </span>
                      <span class="font-medium">{segment().name}</span>
                    </div>
                  </td>
                  <td class={`${tableClasses.cell} ${tableClasses.hideBelow.sm}`}>
                    <Mono>{segment().apiId}</Mono>
                  </td>
                  <td
                    class={`${tableClasses.cell} max-w-80 text-[0.8125rem] text-muted ${tableClasses.hideBelow.md}`}
                  >
                    <span class="line-clamp-2">{segment().description ?? "—"}</span>
                  </td>
                  <td class={`${tableClasses.cell} w-px`}>
                    <Show when={canEdit()}>
                      <div class="flex items-center justify-end gap-1">
                        <div class={REVEAL_ON_HOVER}>
                          <SegmentDrawer segment={segment()} />
                        </div>
                        <RowMenu label={`Actions for segment ${segment().name}`}>
                          <MenuItem
                            destructive
                            aria-label={`Delete segment ${segment().name}`}
                            data-agent-confirm="Deletes the segment; variants stop targeting it"
                            onSelect={() => void onRemove(segment())}
                          >
                            <MenuItemIcon>
                              <Icon name="trash" class="size-4" />
                            </MenuItemIcon>
                            Delete segment
                          </MenuItem>
                        </RowMenu>
                      </div>
                    </Show>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
      <ConfirmDialog controller={confirm.controller} />
    </Show>
  );
}

/** How many variants one entry may have in this environment. */
function VariantLimitCard() {
  const workspace = useWorkspace();
  const environmentId = () => workspace().environment._id;
  const settings = useQuery(() =>
    convexQuery(api.segments.settings, { environmentId: environmentId() }),
  );
  const save = useConvexMutation(api.segments.updateSettings);
  const [draft, setDraft] = createSignal<number | null>(null);
  const [saving, setSaving] = createSignal(false);
  const canEdit = () => workspace().permissions.includes("settings:write");
  const value = () => draft() ?? settings.data.maxVariantsPerEntry;

  const onSave = async () => {
    const max = value();
    setSaving(true);
    try {
      await save({ environmentId: environmentId(), maxVariantsPerEntry: max });
      setDraft(null);
      toast("Limit saved", { description: `${max} variants per entry` });
    } catch (error) {
      toast("Couldn't save the limit", { description: toAppError(error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      title="Variants per entry"
      description={`How many variants one entry may have, from 1 to ${settings.data.limit} (${settings.data.defaultMax} by default). Entries above a lowered limit keep theirs.`}
    >
      <div class="flex items-end gap-2">
        <div class="max-w-48">
          <NumberField
            label="Most variants per entry"
            value={value()}
            disabled={!canEdit()}
            onValueChange={(next) =>
              setDraft(next === null || next === settings.data.maxVariantsPerEntry ? null : next)
            }
          />
        </div>
        <Show when={canEdit()}>
          <Button size="sm" disabled={draft() === null || saving()} onClick={() => void onSave()}>
            Save limit
          </Button>
        </Show>
      </div>
    </Card>
  );
}

interface SegmentFormValues extends Record<string, unknown> {
  apiId: string;
  name: string;
  description: string;
}

/** Adds a segment, or edits `segment`. */
function SegmentDrawer(props: { segment?: Segment }) {
  const workspace = useWorkspace();
  const create = useConvexMutation(api.segments.create);
  const update = useConvexMutation(api.segments.update);
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  // The API ID follows the name until it's edited by hand.
  const [apiIdEdited, setApiIdEdited] = createSignal(false);
  const initial = (): SegmentFormValues => ({
    apiId: props.segment?.apiId ?? "",
    name: props.segment?.name ?? "",
    description: props.segment?.description ?? "",
  });

  const form = createForm<SegmentFormValues>({
    defaultValues: initial(),
    onSubmit: async (values) => {
      const name = values.name.trim();
      const apiId = values.apiId.trim();
      try {
        if (props.segment) {
          await update({
            segmentId: props.segment.id,
            name,
            apiId,
            description: values.description.trim() || null,
          });
          toast("Segment saved", { description: name });
        } else {
          await create({
            environmentId: workspace().environment._id,
            apiId,
            name,
            ...(values.description.trim() ? { description: values.description.trim() } : {}),
          });
          toast("Segment added", { description: name });
        }
        setOpen(false);
      } catch (cause) {
        const appError = toAppError(cause);
        const fieldErrors = fieldErrorsOf(appError);
        form.setErrors(fieldErrors);
        setError(Object.keys(fieldErrors).length > 0 ? null : appError.message);
      }
    },
  });
  const apiIdError = () => {
    const apiId = form.values().apiId.trim();
    return apiId && !API_ID_PATTERN.test(apiId)
      ? "A letter, then letters, digits or underscores."
      : form.errors().apiId;
  };

  return (
    <FormDrawer
      trigger={props.segment ? "Edit" : "Add segment"}
      triggerLabel={props.segment ? `Edit segment ${props.segment.name}` : undefined}
      triggerVariant={props.segment ? "ghost" : "solid"}
      triggerSize={props.segment ? "sm" : "md"}
      title={props.segment ? `Edit ${props.segment.name}` : "Add a segment"}
      description={
        props.segment
          ? "Reads name the segment by its API ID: changing it changes what they must send."
          : `Adds a segment to the ${workspace().environment.displayName} environment.`
      }
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(initial());
          form.setErrors({});
          setApiIdEdited(false);
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel={props.segment ? "Save segment" : "Add segment"}
      submitting={form.isSubmitting()}
    >
      <TextField
        label="Name"
        placeholder="VIP customers"
        value={form.values().name}
        error={form.errors().name}
        onValueChange={(value) => {
          form.setValue("name", value);
          if (!props.segment && !apiIdEdited()) {
            form.setValue(
              "apiId",
              value
                .trim()
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "_")
                .replace(/^[^a-z]+|_+$/g, "")
                .slice(0, 64),
            );
          }
        }}
      />
      <TextField
        label="API ID"
        description='How reads name it, e.g. segments: ["vip_customers"].'
        placeholder="vip_customers"
        value={form.values().apiId}
        error={apiIdError()}
        onValueChange={(value) => {
          setApiIdEdited(true);
          form.setValue("apiId", value);
        }}
      />
      <TextAreaField
        label="Description"
        description="Who's in it, for editors choosing segments."
        rows={3}
        value={form.values().description}
        error={form.errors().description}
        onValueChange={(value) => form.setValue("description", value)}
      />
      <FormError message={error()} />
    </FormDrawer>
  );
}
