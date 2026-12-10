import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { type FieldDef, isDeepEqual, type ModelDef, variantFields } from "@tessera/core";
import {
  Badge,
  Button,
  Card,
  FormDrawer,
  Icon,
  IconButton,
  MultiSelectField,
  StatusBadge,
  TextField,
} from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { Menu, MenuContent, MenuItem, MenuItemIcon, MenuTrigger } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Loading, Show } from "solid-js";
import { type Confirmation, ConfirmDialog } from "~/components/settings/parts";
import { api, type Id } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { LockedFields } from "./contentAccess";
import { FieldSection } from "./FieldGroups";
import { FieldInput } from "./FieldInput";
import { type FormValues, toData, toFormValues } from "./formValues";
import { PublishIssues, recordPublishFailure } from "./PublishIssues";

/**
 * Entry variants in the editor (PERS-01, docs/VARIANTS.md): a switcher between the entry and its
 * variants above the fields, the variant's own editor in their place, and a sidebar card. A
 * variant holds values for the model's variant fields only; the rest show the entry's values.
 */

type VariantList = FunctionReturnType<typeof api.variants.list>;
type Variant = VariantList["variants"][number];

/** The variant each open entry's editor shows, by entry id; none means the entry itself. */
const [openVariants, setOpenVariants] = createSignal<Record<string, Id<"entryVariants">>>({});

/** The variant the editor of `entryId` shows, or null for the entry itself. */
export const openVariant = (entryId: string): Id<"entryVariants"> | null =>
  openVariants()[entryId] ?? null;

/** Shows `variantId` (null: the entry itself) in the editor of `entryId`. */
export function showVariant(entryId: string, variantId: Id<"entryVariants"> | null) {
  setOpenVariants((current) => {
    const { [entryId]: _shown, ...rest } = current;
    return variantId ? { ...rest, [entryId]: variantId } : rest;
  });
}

/** A variant's label: its name, else its segments' names. */
const variantLabel = (variant: Variant) =>
  variant.name ?? (variant.segments.map((segment) => segment.name).join(", ") || "No segments");

const PILL_CLASS =
  "inline-flex h-7 max-w-56 shrink-0 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-[0.8125rem] text-muted transition-colors hover:text-ink aria-pressed:border-brand/40 aria-pressed:bg-brand-soft aria-pressed:font-medium aria-pressed:text-brand dark:aria-pressed:border-brand/50";

const STATUS_DOTS = {
  draft: "bg-zinc-400",
  published: "bg-emerald-500",
  changed: "bg-amber-500",
} as const;

/** Base or one of the entry's variants, with Add variant: above the fields. */
export function VariantSwitcher(props: {
  entryId: Id<"entries">;
  model: ModelDef;
  locale: string;
}) {
  const workspace = useWorkspace();
  const list = useQuery(() =>
    convexQuery(api.variants.list, { entryId: props.entryId, locale: props.locale }),
  );
  const canEdit = () => workspace().permissions.includes("content:update");
  const shown = () => openVariant(props.entryId);
  return (
    <Loading fallback={<div class="h-7" />}>
      <fieldset class="m-0 flex min-w-0 flex-wrap items-center gap-1.5 border-0 p-0">
        <legend class="sr-only">Variant</legend>
        <button
          type="button"
          class={PILL_CLASS}
          aria-pressed={shown() === null ? "true" : "false"}
          onClick={() => showVariant(props.entryId, null)}
        >
          <Icon name="fileText" class="size-3.5" />
          Base entry
        </button>
        <For each={list.data.variants} keyed={(variant) => variant.id}>
          {(variant) => (
            <button
              type="button"
              class={PILL_CLASS}
              aria-pressed={shown() === variant().id ? "true" : "false"}
              title={`${variantLabel(variant())}: ${variant().status}`}
              onClick={() => showVariant(props.entryId, variant().id)}
            >
              <span
                aria-hidden="true"
                class={`size-1.5 shrink-0 rounded-full ${STATUS_DOTS[variant().status]}`}
              />
              <span class="truncate" title={variantLabel(variant())}>
                {variantLabel(variant())}
              </span>
            </button>
          )}
        </For>
        <Show when={canEdit() && list.data.variants.length < list.data.max}>
          <VariantSettingsDrawer
            entryId={props.entryId}
            locale={props.locale}
            trigger="+ Add variant"
            triggerVariant="ghost"
          />
        </Show>
        <span class="ml-auto text-xs text-muted">
          {list.data.variants.length} of {list.data.max} variants
        </span>
      </fieldset>
    </Loading>
  );
}

interface VariantFormValues extends Record<string, unknown> {
  name: string;
  segmentIds: string[];
}

/** Picks a variant's segments and name: adds one to the entry, or edits `variant`. */
function VariantSettingsDrawer(props: {
  entryId: Id<"entries">;
  locale: string;
  variant?: Variant;
  trigger: string;
  triggerVariant: "solid" | "outline" | "ghost";
}) {
  const workspace = useWorkspace();
  const segments = useQuery(() =>
    convexQuery(api.segments.list, { environmentId: workspace().environment._id }),
  );
  const create = useConvexMutation(api.variants.create);
  const configure = useConvexMutation(api.variants.configure);
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const initial = (): VariantFormValues => ({
    name: props.variant?.name ?? "",
    segmentIds: props.variant?.segments.map((segment) => segment.id) ?? [],
  });
  const form = createForm<VariantFormValues>({
    defaultValues: initial(),
    onSubmit: async (values) => {
      const segmentIds = segments.data
        .filter((segment) => values.segmentIds.includes(segment.id))
        .map((segment) => segment.id);
      const name = values.name.trim();
      try {
        if (props.variant) {
          await configure({ variantId: props.variant.id, name: name || null, segmentIds });
          toast("Variant saved");
        } else {
          const variantId = await create({
            entryId: props.entryId,
            segmentIds,
            locale: props.locale,
            ...(name ? { name } : {}),
          });
          showVariant(props.entryId, variantId);
          toast("Variant added", { description: "Override the fields it should change." });
        }
        setOpen(false);
      } catch (cause) {
        const appError = toAppError(cause);
        setError(appError.message);
        form.setErrors(fieldErrorsOf(appError));
      }
    },
  });

  return (
    <FormDrawer
      trigger={props.trigger}
      triggerLabel={props.variant ? `Edit segments of ${variantLabel(props.variant)}` : undefined}
      triggerVariant={props.triggerVariant}
      triggerSize="sm"
      title={props.variant ? `Edit ${variantLabel(props.variant)}` : "Add a variant"}
      description={
        props.variant
          ? "Segments aren't staged: a published variant targets its new segments at once."
          : "A variant gives readers in its segments their own values for the model's variant fields. It's drafted and published on its own."
      }
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(initial());
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel={props.variant ? "Save variant" : "Add variant"}
      submitting={form.isSubmitting()}
    >
      <Loading fallback={null}>
        <Show
          when={segments.data.length > 0}
          fallback={
            <p class="m-0 rounded-lg border border-dashed border-line p-4 text-[0.8125rem] text-muted">
              This environment has no segments yet. Add them in Settings → Segments.
            </p>
          }
        >
          <MultiSelectField
            label="Segments"
            description="Readers in any of these get the variant."
            placeholder="Choose segments…"
            options={segments.data.map((segment) => ({ value: segment.id, label: segment.name }))}
            value={form.values().segmentIds}
            error={form.errors().segmentIds}
            onValueChange={(value) => form.setValue("segmentIds", value)}
          />
        </Show>
      </Loading>
      <TextField
        label="Name"
        description="Optional; the segments name it otherwise."
        placeholder="Spring promo for VIPs"
        value={form.values().name}
        onValueChange={(value) => form.setValue("name", value)}
      />
      <Show when={error()}>
        {(message) => (
          <p role="alert" class="m-0 text-xs text-red-600 dark:text-red-400">
            {message()}
          </p>
        )}
      </Show>
    </FormDrawer>
  );
}

/**
 * The open variant in place of the entry's fields: its variant fields, each using the entry's
 * value until overridden, then the entry's other fields read-only. Save, Publish and the ⋯ menu
 * here act on the variant; the bar above acts on the entry.
 */
export function VariantEditor(props: {
  entryId: Id<"entries">;
  variantId: Id<"entryVariants">;
  model: ModelDef;
  locale: string;
  /** The entry's draft as the form shows it. */
  baseValues: () => FormValues;
  /** Opens the entry, and this variant, in another locale. */
  onLocaleChange: (locale: string) => void;
}) {
  const list = useQuery(() =>
    convexQuery(api.variants.list, { entryId: props.entryId, locale: props.locale }),
  );
  return (
    <Loading fallback={null}>
      <Show
        when={list.data.variants.find((variant) => variant.id === props.variantId)}
        fallback={
          <p class="m-0 text-sm text-muted">
            This variant no longer exists.{" "}
            <button type="button" class="link" onClick={() => showVariant(props.entryId, null)}>
              Back to the entry
            </button>
          </p>
        }
      >
        {(variant) => (
          // Starts over for another variant or locale once its data has arrived.
          <For each={[`${variant().id}:${props.locale}`]}>
            {() => <VariantForm {...props} variant={variant()} max={list.data.max} />}
          </For>
        )}
      </Show>
    </Loading>
  );
}

function VariantForm(props: {
  entryId: Id<"entries">;
  model: ModelDef;
  locale: string;
  baseValues: () => FormValues;
  onLocaleChange: (locale: string) => void;
  variant: Variant;
  max: number;
}) {
  const workspace = useWorkspace();
  const can = (permission: string) => workspace().permissions.some((held) => held === permission);
  const update = useConvexMutation(api.variants.update);
  const publish = useConvexMutation(api.variants.publish);
  const unpublish = useConvexMutation(api.variants.unpublish);
  const remove = useConvexMutation(api.variants.remove);
  const confirm = createConfirm<Confirmation>();
  const [busy, setBusy] = createSignal(false);
  const varying = variantFields(props.model);
  const fieldsModel: ModelDef = { ...props.model, fields: varying };
  const shared = props.model.fields.filter((field) => !field.variant);
  const initialValues = toFormValues(fieldsModel, workspace().snapshot, props.variant.data);
  const initialOverrides: Record<string, boolean> = Object.fromEntries(
    varying.map((field) => [field.apiId, field.apiId in props.variant.data]),
  );
  const [overrides, setOverrides] = createSignal(initialOverrides);
  const form = createForm<FormValues>({ defaultValues: initialValues, onSubmit: () => undefined });
  const [savedValues, setSavedValues] = createSignal(initialValues);
  const [savedOverrides, setSavedOverrides] = createSignal(initialOverrides);
  const dirty = () =>
    !isDeepEqual(form.values(), savedValues()) || !isDeepEqual(overrides(), savedOverrides());
  const published = () => props.variant.documentInStages.includes("PUBLISHED");

  /** Saves the draft when it changed; false when it couldn't be saved. */
  const save = async (): Promise<boolean> => {
    if (!dirty()) return true;
    const result = toData(fieldsModel, workspace().snapshot, form.values());
    if ("errors" in result) {
      form.setErrors(result.errors);
      return false;
    }
    const data = Object.fromEntries(
      varying.map((field) => [
        field.apiId,
        overrides()[field.apiId] ? (result.data[field.apiId] ?? null) : null,
      ]),
    );
    try {
      await update({ variantId: props.variant.id, locale: props.locale, data });
      setSavedValues(form.values());
      setSavedOverrides(overrides());
      return true;
    } catch (cause) {
      const appError = toAppError(cause);
      form.setErrors(fieldErrorsOf(appError));
      toast("Couldn't save the variant", { description: appError.message });
      return false;
    }
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };
  const onSave = () =>
    run(async () => {
      if (await save()) toast("Variant draft saved");
    });
  const onPublish = () =>
    run(async () => {
      if (!(await save())) return;
      try {
        await publish({ variantId: props.variant.id });
        recordPublishFailure(props.variant.id, null);
        toast("Variant published", { description: variantLabel(props.variant) });
      } catch (cause) {
        const appError = toAppError(cause);
        // Every problem that blocked it, in every locale (PUB-08): this locale's on its fields.
        recordPublishFailure(props.variant.id, appError);
        form.setErrors(fieldErrorsOf(appError, props.locale));
        toast("Couldn't publish the variant", { description: appError.message });
      }
    });
  const onUnpublish = () =>
    run(async () => {
      try {
        await unpublish({ variantId: props.variant.id });
        toast("Variant unpublished", {
          description: "Readers in its segments get the entry again.",
        });
      } catch (cause) {
        toast("Couldn't unpublish the variant", { description: toAppError(cause).message });
      }
    });
  const onDelete = async () => {
    const confirmed = await confirm({
      title: `Delete ${variantLabel(props.variant)}?`,
      description: published()
        ? "It's published: readers in its segments get the entry's own values again. Its drafts and versions go too."
        : "Its draft and versions are deleted. The entry itself stays as it is.",
      action: "Delete variant",
    });
    if (!confirmed) return;
    await run(async () => {
      try {
        await remove({ variantId: props.variant.id });
        showVariant(props.entryId, null);
        toast("Variant deleted");
      } catch (cause) {
        toast("Couldn't delete the variant", { description: toAppError(cause).message });
      }
    });
  };

  const setOverride = (field: FieldDef, on: boolean) => {
    // Overriding starts from the entry's value; going back clears the variant's.
    form.setValue(field.apiId, on ? props.baseValues()[field.apiId] : initialValues[field.apiId]);
    setOverrides((current) => ({ ...current, [field.apiId]: on }));
  };

  return (
    <fieldset
      class="m-0 flex min-w-0 flex-col gap-6 border-0 p-0"
      onKeyDown={(event) => {
        // The entry's form surrounds this one: Enter and ⌘S act on the variant, not the entry.
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
          event.preventDefault();
        } else if (event.key === "s" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          event.stopPropagation();
          if (!busy()) void onSave();
        }
      }}
    >
      <legend class="sr-only">Variant {variantLabel(props.variant)}</legend>
      <PublishIssues
        id={props.variant.id}
        locale={props.locale}
        languageOf={(code) =>
          workspace().environment.locales.find((locale) => locale.code === code)?.displayName ??
          code
        }
        onLocaleChange={(locale) => props.onLocaleChange(locale)}
        setErrors={(errors) => form.setErrors(errors)}
      />
      <Card
        title={variantLabel(props.variant)}
        description={
          <span class="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={props.variant.status} />
            <For each={props.variant.segments}>
              {(segment) => (
                <Badge>
                  <Icon name="users" class="size-3" />
                  {segment.name}
                </Badge>
              )}
            </For>
          </span>
        }
        actions={
          <Show when={can("content:update")}>
            <div class="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="ghost"
                disabled={busy() || !dirty()}
                onClick={() => void onSave()}
              >
                {dirty() ? "Save draft" : "Saved"}
              </Button>
              <Show when={can("content:publish")}>
                <Button size="sm" disabled={busy()} onClick={() => void onPublish()}>
                  <Icon name="send" class="size-3.5" />
                  Publish variant
                </Button>
              </Show>
              <Menu>
                <MenuTrigger
                  data-variant="ghost"
                  data-size="sm"
                  data-icon-only=""
                  aria-label="Variant actions"
                  title="Variant actions"
                >
                  <Icon name="ellipsis" class="size-4" />
                </MenuTrigger>
                <MenuContent class="min-w-52">
                  <Show when={published() && can("content:publish")}>
                    <MenuItem disabled={busy()} onSelect={() => void onUnpublish()}>
                      <MenuItemIcon>
                        <Icon name="eye" class="size-4" />
                      </MenuItemIcon>
                      Unpublish variant
                    </MenuItem>
                  </Show>
                  <MenuItem
                    destructive
                    disabled={busy() || (published() && !can("content:publish"))}
                    data-agent-confirm="Deletes the variant, published or not"
                    onSelect={() => void onDelete()}
                  >
                    <MenuItemIcon>
                      <Icon name="trash" class="size-4" />
                    </MenuItemIcon>
                    Delete variant
                  </MenuItem>
                </MenuContent>
              </Menu>
            </div>
          </Show>
        }
      >
        <div class="flex flex-col gap-1 text-[0.8125rem] text-muted">
          <p class="m-0">
            Readers in these segments get this variant's values for the fields it overrides, once
            it's published; the entry must be published too. Save and Publish here act on the
            variant, the bar above on the entry.
          </p>
          <Show when={can("content:update")}>
            <span>
              <VariantSettingsDrawer
                entryId={props.entryId}
                locale={props.locale}
                variant={props.variant}
                trigger="Edit segments"
                triggerVariant="outline"
              />
            </span>
          </Show>
        </div>
      </Card>
      <For each={varying}>
        {(field) => (
          // The Override / × control sits outside the fieldset, which disables the inherited
          // value's widget; inside it, the control itself would be disabled too.
          <div class="relative">
            <fieldset
              disabled={!overrides()[field.apiId] || !can("content:update")}
              class="group/field m-0 min-w-0 border-0 p-0"
            >
              <FieldInput
                field={field}
                path={field.apiId}
                value={
                  overrides()[field.apiId]
                    ? form.values()[field.apiId]
                    : props.baseValues()[field.apiId]
                }
                onValueChange={(next) => form.setValue(field.apiId, next)}
                errors={form.errors()}
                locale={props.locale}
              />
              <Show when={!overrides()[field.apiId]}>
                <p class="m-0 mt-1 text-xs text-muted">
                  The entry's value; override it to change it here.
                </p>
              </Show>
            </fieldset>
            <Show when={can("content:update")}>
              <div class="absolute top-0 right-0 flex items-center">
                <Show
                  when={overrides()[field.apiId]}
                  fallback={
                    <Button size="sm" variant="ghost" onClick={() => setOverride(field, true)}>
                      Override
                    </Button>
                  }
                >
                  <IconButton
                    icon="x"
                    variant="ghost"
                    size="sm"
                    label={`Use the entry's ${field.displayName}`}
                    onClick={() => setOverride(field, false)}
                  />
                </Show>
              </div>
            </Show>
          </div>
        )}
      </For>
      <Show when={shared.length > 0}>
        <FieldSection
          group={{
            id: "variant_shared",
            apiId: "shared",
            kind: "section",
            displayName: "From the entry",
            description: "Fields that don't vary: every variant shows the entry's values.",
            collapsed: true,
          }}
          errors={0}
        >
          <LockedFields value={() => true}>
            <fieldset disabled class="m-0 flex min-w-0 flex-col gap-6 border-0 p-0">
              <For each={shared}>
                {(field) => (
                  <FieldInput
                    field={field}
                    path={field.apiId}
                    value={props.baseValues()[field.apiId]}
                    onValueChange={() => undefined}
                    errors={{}}
                    locale={props.locale}
                  />
                )}
              </For>
            </fieldset>
          </LockedFields>
        </FieldSection>
      </Show>
      <ConfirmDialog controller={confirm.controller} />
    </fieldset>
  );
}

/** The sidebar's count and list of the entry's variants; a click opens one in the editor. */
export function VariantsCard(props: { entryId: Id<"entries">; locale: string }) {
  const list = useQuery(() =>
    convexQuery(api.variants.list, { entryId: props.entryId, locale: props.locale }),
  );
  return (
    <Loading fallback={null}>
      <Card
        title="Variants"
        actions={
          <span class="text-xs text-muted">
            {list.data.variants.length} of {list.data.max}
          </span>
        }
      >
        <Show
          when={list.data.variants.length > 0}
          fallback={
            <p class="m-0 text-[0.8125rem] text-muted">
              None yet. Add one above the fields to give segments their own values.
            </p>
          }
        >
          <ul class="m-0 flex list-none flex-col gap-1 p-0">
            <For each={list.data.variants} keyed={(variant) => variant.id}>
              {(variant) => (
                <li>
                  <button
                    type="button"
                    class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[0.8125rem] hover:bg-canvas"
                    onClick={() => showVariant(props.entryId, variant().id)}
                  >
                    <span class="min-w-0 flex-1 truncate" title={variantLabel(variant())}>
                      {variantLabel(variant())}
                    </span>
                    <StatusBadge status={variant().status} />
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Card>
    </Loading>
  );
}
