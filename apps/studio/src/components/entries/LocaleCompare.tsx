import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera-cms/convex-solid";
import { type FieldDef, hasLocalizedInner, innerValueKey } from "@tessera-cms/core";
import { Icon, Skeleton } from "@tessera-cms/ui";
import { For, Loading, Match, Show, Switch } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { blockValuesOf, componentByApiId, widgetOf } from "./formValues";
import { richTextBlocks, textDirection } from "./locales";

/** How many of something a value holds, for values shown as a count. */
const countOf = (value: unknown) => (Array.isArray(value) ? value.length : value ? 1 : 0);

/**
 * A field's value to read, not edit: text as written (rich text by paragraph), yes/no, and
 * counts for references, assets and blocks. "Empty" when there's nothing.
 */
export function ValuePreview(props: { field: FieldDef; value: unknown; dir?: "rtl" | undefined }) {
  const widget = () => widgetOf(props.field);
  const blocks = () => (widget() === "richText" ? richTextBlocks(props.value) : []);
  const isEmpty = () =>
    props.value === null ||
    props.value === undefined ||
    props.value === "" ||
    (Array.isArray(props.value) && props.value.length === 0) ||
    (widget() === "richText" && blocks().every((block) => !block.trim()));
  return (
    <div dir={props.dir} class="min-w-0 text-sm leading-6 break-words">
      <Switch
        fallback={
          <p class="m-0 whitespace-pre-wrap">
            {typeof props.value === "string" ? props.value : JSON.stringify(props.value)}
          </p>
        }
      >
        <Match when={isEmpty()}>
          <span class="text-muted italic">{t("common.empty")}</span>
        </Match>
        <Match when={widget() === "richText"}>
          <div class="flex flex-col gap-2">
            <For each={blocks()}>{(block) => <p class="m-0">{block}</p>}</For>
          </div>
        </Match>
        <Match when={widget() === "switch"}>
          {props.value === true ? t("common.yes") : t("common.no")}
        </Match>
        <Match when={widget() === "reference"}>
          {t("localeCompare.linkedEntries", { count: countOf(props.value) })}
        </Match>
        <Match when={widget() === "asset"}>
          {t("localeCompare.assets", { count: countOf(props.value) })}
        </Match>
        <Match when={widget() === "component"}>
          <BlocksPreview field={props.field} value={props.value} dir={props.dir} />
        </Match>
      </Switch>
    </div>
  );
}

/**
 * A component field's blocks to read: each block's type and position, then its fields' values.
 * `inherited` (shared blocks) limits them to the localized inner fields, the ones that differ
 * per locale, and says which of those show a fallback locale's value.
 */
function BlocksPreview(props: {
  field: FieldDef;
  value: unknown;
  dir?: "rtl" | undefined;
  inherited?: ((itemId: string, apiId: string) => boolean) | undefined;
}) {
  const workspace = useWorkspace();
  return (
    <ol class="m-0 flex list-none flex-col gap-2 p-0">
      {/* Items as the API returns them have the shape of the form's blocks. */}
      <For each={blockValuesOf(props.value)}>
        {(item, index) => {
          const component = () => componentByApiId(workspace().snapshot, item.component);
          const fields = () =>
            (component()?.fields ?? []).filter((inner) =>
              props.inherited
                ? inner.localized || hasLocalizedInner(workspace().snapshot, inner)
                : true,
            );
          return (
            <li class="flex min-w-0 flex-col gap-1">
              <span class="text-xs font-medium text-muted">
                {component()?.displayName ?? item.component}
                {props.field.list ? ` ${index() + 1}` : ""}
              </span>
              <dl class="m-0 flex flex-col gap-1 border-s border-line ps-2.5">
                <For each={fields()}>
                  {(inner) => (
                    <div class="flex min-w-0 flex-col">
                      <dt class="flex items-center gap-1.5 text-[11px] text-muted">
                        {inner.displayName}
                        <Show when={inner.localized && props.inherited?.(item.id, inner.apiId)}>
                          <span>{t("localeCompare.fallback")}</span>
                        </Show>
                      </dt>
                      <dd class="m-0 min-w-0">
                        <Show
                          when={props.inherited && inner.type === "component" && !inner.localized}
                          fallback={
                            <ValuePreview
                              field={inner}
                              value={item.data[inner.apiId] ?? null}
                              dir={props.dir}
                            />
                          }
                        >
                          <BlocksPreview
                            field={inner}
                            value={item.data[inner.apiId] ?? null}
                            dir={props.dir}
                            inherited={props.inherited}
                          />
                        </Show>
                      </dd>
                    </div>
                  )}
                </For>
              </dl>
            </li>
          );
        }}
      </For>
    </ol>
  );
}

/**
 * The other column of side-by-side editing: `field`'s value in `locale`'s draft, as people
 * reading that locale see it (a fallback locale's value says so). Shared fields say they're
 * shared instead; shared blocks show their localized inner values, block by block.
 */
export function CompareCell(props: { entryId: Id<"entries">; field: FieldDef; locale: string }) {
  const workspace = useWorkspace();
  const language = () =>
    workspace().environment.locales.find((locale) => locale.code === props.locale)?.displayName ??
    props.locale;
  const view = useQuery(() =>
    convexQuery(api.entries.get, { entryId: props.entryId, stage: "DRAFT", locale: props.locale }),
  );
  const status = useQuery(() =>
    convexQuery(api.localization.localeStatus, { entryId: props.entryId }),
  );
  const value = () => view.data?.data[props.field.apiId] ?? null;
  const row = () => status.data.find((candidate) => candidate.locale === props.locale);
  const inherited = () =>
    value() !== null && value() !== "" && !row()?.translated.includes(props.field.apiId);
  /** Shared blocks with localized inner fields: their values differ per locale. */
  const sharedBlocks = () => hasLocalizedInner(workspace().snapshot, props.field);
  const innerInherited = (itemId: string, apiId: string) =>
    !row()
      ?.translatedInner.find((inner) => inner.field === props.field.apiId)
      ?.keys.includes(innerValueKey(itemId, apiId));
  return (
    <section
      aria-label={t("localeCompare.in", {
        displayName: props.field.displayName,
        language: language(),
      })}
      class="flex min-w-0 flex-col gap-1.5"
    >
      <Show
        when={props.field.localized || sharedBlocks()}
        fallback={
          <>
            <div aria-hidden="true" class="min-h-7" />
            <p class="m-0 px-1 py-2 text-xs text-muted">{t("localeCompare.sharedByEveryLocale")}</p>
          </>
        }
      >
        <div class="flex min-h-7 items-center gap-2 text-xs text-muted">
          <span class="inline-flex items-center gap-1 rounded-md px-1.5 py-px text-[11px] font-medium uppercase ring-1 ring-line ring-inset">
            <Icon name="globe" class="size-3" />
            {props.locale}
          </span>
          {language()}
          <Loading fallback={null}>
            <Show when={props.field.localized && inherited()}>
              <span title={t("localeCompare.noValueYetThisIsIts", { language: language() })}>
                {t("localeCompare.fallback")}
              </span>
            </Show>
          </Loading>
        </div>
        <div class="rounded-lg bg-canvas px-3 py-2 ring-1 ring-line ring-inset">
          <Loading fallback={<Skeleton class="h-5 w-2/3" />}>
            <Show
              when={sharedBlocks()}
              fallback={
                <ValuePreview
                  field={props.field}
                  value={value()}
                  dir={textDirection(props.locale)}
                />
              }
            >
              <BlocksPreview
                field={props.field}
                value={value()}
                dir={textDirection(props.locale)}
                inherited={innerInherited}
              />
            </Show>
          </Loading>
        </div>
      </Show>
    </section>
  );
}
