import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera/convex-solid";
import type { FieldDef } from "@tessera/core";
import { Icon, Skeleton } from "@tessera/ui";
import { For, Loading, Match, Show, Switch } from "solid-js";
import { api, type Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { widgetOf } from "./formValues";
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
          <span class="text-muted italic">Empty</span>
        </Match>
        <Match when={widget() === "richText"}>
          <div class="flex flex-col gap-2">
            <For each={blocks()}>{(block) => <p class="m-0">{block}</p>}</For>
          </div>
        </Match>
        <Match when={widget() === "switch"}>{props.value === true ? "Yes" : "No"}</Match>
        <Match when={widget() === "reference"}>
          {countOf(props.value) === 1 ? "1 linked entry" : `${countOf(props.value)} linked entries`}
        </Match>
        <Match when={widget() === "asset"}>
          {countOf(props.value) === 1 ? "1 asset" : `${countOf(props.value)} assets`}
        </Match>
        <Match when={widget() === "component"}>
          {countOf(props.value) === 1 ? "1 block" : `${countOf(props.value)} blocks`}
        </Match>
      </Switch>
    </div>
  );
}

/**
 * The other column of side-by-side editing: `field`'s value in `locale`'s draft, as people
 * reading that locale see it (a fallback locale's value says so). Shared fields say they're
 * shared instead.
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
  const inherited = () =>
    value() !== null &&
    value() !== "" &&
    !status.data.find((row) => row.locale === props.locale)?.translated.includes(props.field.apiId);
  return (
    <section
      aria-label={`${props.field.displayName} in ${language()}`}
      class="flex min-w-0 flex-col gap-1.5"
    >
      <Show
        when={props.field.localized}
        fallback={
          <>
            <div aria-hidden="true" class="min-h-7" />
            <p class="m-0 px-1 py-2 text-xs text-muted">Shared by every locale</p>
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
            <Show when={inherited()}>
              <span title={`No ${language()} value yet: this is its fallback locale's`}>
                · Fallback
              </span>
            </Show>
          </Loading>
        </div>
        <div class="rounded-lg bg-canvas px-3 py-2 ring-1 ring-line ring-inset">
          <Loading fallback={<Skeleton class="h-5 w-2/3" />}>
            <ValuePreview field={props.field} value={value()} dir={textDirection(props.locale)} />
          </Loading>
        </div>
      </Show>
    </section>
  );
}
