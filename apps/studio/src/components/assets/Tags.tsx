import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera-cms/convex-solid";
import { Badge, Button, CheckboxControl, Icon } from "@tessera-cms/ui";
import {
  Combobox,
  ComboboxChip,
  ComboboxChipRemove,
  ComboboxChips,
  ComboboxContent,
  ComboboxCreate,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxLabel,
  ComboboxList,
  ComboboxValue,
} from "@ui-sdk/solid/combobox";
import { Input } from "@ui-sdk/solid/input";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/solid/popover";
import { createSignal, For, Show } from "solid-js";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

/** A tag as the backend stores it: trimmed, single-spaced, lower case. */
export const normalizeTag = (tag: string) => tag.trim().replace(/\s+/g, " ").toLowerCase();

/** The environment's tags, most used first; one query shared by every tag control. */
function useTags() {
  const workspace = useWorkspace();
  return useQuery(() =>
    convexQuery(api.assetTags.list, { environmentId: workspace().environment._id, limit: 200 }),
  );
}

/**
 * Tags as chips with autocomplete from the library's tags (AST-04). Typing a tag that doesn't
 * exist yet offers to add it. Changes go to `onChange` at once.
 */
export function TagEditor(props: {
  value: readonly string[];
  onChange: (tags: string[]) => void;
  label?: string;
  disabled?: boolean;
}) {
  const [query, setQuery] = createSignal("");
  const tags = useTags();
  const options = () => {
    const known = (tags.data ?? []).map((entry) => entry.tag);
    return [...new Set([...props.value, ...known])];
  };
  return (
    <Combobox
      multiple
      value={[...props.value]}
      onValueChange={(value) => props.onChange((value as string[] | null) ?? [])}
      query={query()}
      onQueryChange={(text) => setQuery(text)}
      disabled={props.disabled}
    >
      <div class="flex flex-col gap-1.5">
        <ComboboxLabel class="text-[0.8125rem] font-medium text-ink">
          {props.label ?? t("common.tags")}
        </ComboboxLabel>
        <ComboboxChips class="flex min-h-9 flex-wrap items-center gap-1 rounded-lg border border-line bg-surface px-1.5 py-1 focus-within:ring-2 focus-within:ring-brand/40">
          <ComboboxValue>
            {(state) => (
              <For each={state.value as string[]}>
                {(tag) => (
                  <ComboboxChip
                    value={tag}
                    class="inline-flex h-6 items-center gap-1 rounded-md bg-brand-soft pe-1 ps-2 text-xs font-medium text-brand"
                  >
                    {tag}
                    <ComboboxChipRemove
                      aria-label={t("tags.remove", { tag })}
                      class="flex size-4 items-center justify-center rounded-sm hover:bg-brand/15"
                    >
                      <Icon name="x" class="size-3" />
                    </ComboboxChipRemove>
                  </ComboboxChip>
                )}
              </For>
            )}
          </ComboboxValue>
          <ComboboxInput
            placeholder={props.value.length > 0 ? t("tags.add") : t("tags.addTags")}
            class="h-7 min-w-24 flex-1 border-0 bg-transparent px-1 text-[0.8125rem] shadow-none outline-none focus:ring-0"
          />
        </ComboboxChips>
      </div>
      <ComboboxContent>
        <ComboboxEmpty>{t("tags.noTagsYetTypeOneTo")}</ComboboxEmpty>
        <ComboboxList>
          <For each={options()}>
            {(tag) => (
              <ComboboxItem value={tag} label={tag}>
                {tag}
                <ComboboxItemIndicator>
                  <Icon name="check" class="size-3.5" />
                </ComboboxItemIndicator>
              </ComboboxItem>
            )}
          </For>
          <ComboboxCreate
            minLength={1}
            onCreate={(text) => {
              const tag = normalizeTag(text);
              if (tag && !props.value.includes(tag)) props.onChange([...props.value, tag]);
              setQuery("");
            }}
          >
            {(state) => (
              <>
                <Icon name="plus" class="size-3.5" />
                {t("tags.add2", { normalizeTag: normalizeTag(state.query) })}
              </>
            )}
          </ComboboxCreate>
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

/** Tag chips for display. */
export function TagList(props: { tags: readonly string[] }) {
  return (
    <ul aria-label={t("common.tags")} class="m-0 flex list-none flex-wrap gap-1 p-0">
      <For each={props.tags}>
        {(tag) => (
          <li>
            <Badge>{tag}</Badge>
          </li>
        )}
      </For>
    </ul>
  );
}

/**
 * The toolbar's tag filter: a popover listing the library's tags with how many assets carry
 * each; the library shows assets with any ticked tag.
 */
export function TagFilter(props: { value: readonly string[]; onChange: (tags: string[]) => void }) {
  const [text, setText] = createSignal("");
  const tags = useTags();
  const shown = () => (tags.data ?? []).filter((entry) => entry.tag.includes(normalizeTag(text())));
  const toggle = (tag: string, on: boolean) =>
    props.onChange(on ? [...props.value, tag] : props.value.filter((other) => other !== tag));
  return (
    <Popover>
      <PopoverTrigger
        data-size="sm"
        class={`shrink-0 ${props.value.length > 0 ? "border-brand/40 text-brand" : ""}`}
        aria-label={
          props.value.length > 0
            ? t("tags.tags2", { value: props.value.join(", ") })
            : t("tags.filterByTag")
        }
      >
        <Icon name="hash" />
        <span class="max-w-40 truncate">
          {props.value.length > 0
            ? props.value.length === 1
              ? props.value[0]
              : t("tags.tags", { count: props.value.length })
            : t("common.tags")}
        </span>
      </PopoverTrigger>
      <PopoverContent class="w-64 gap-2 p-2">
        <PopoverTitle class="sr-only">{t("tags.filterByTag")}</PopoverTitle>
        <Input
          type="search"
          aria-label={t("tags.findATag")}
          placeholder={t("tags.findATag2")}
          value={text()}
          onValueChange={(value) => setText(value)}
          class="h-8 text-[0.8125rem]"
        />
        <ul
          aria-label={t("common.tags")}
          class="m-0 flex max-h-64 list-none flex-col overflow-y-auto p-0"
        >
          <For each={shown()}>
            {(entry) => (
              <li class="flex h-8 items-center gap-2 rounded-md px-2 text-[0.8125rem] hover:bg-zinc-100 dark:hover:bg-white/6">
                <CheckboxControl
                  label={entry.tag}
                  checked={props.value.includes(entry.tag)}
                  onCheckedChange={(checked) => toggle(entry.tag, checked)}
                />
                <button
                  type="button"
                  tabindex={-1}
                  class="min-w-0 flex-1 truncate text-start"
                  onClick={() => toggle(entry.tag, !props.value.includes(entry.tag))}
                >
                  {entry.tag}
                </button>
                <span class="text-xs text-muted tabular-nums">{entry.count}</span>
              </li>
            )}
          </For>
        </ul>
        <Show when={shown().length === 0}>
          <p class="m-0 px-2 py-1.5 text-xs text-muted">
            {text() ? t("tags.noTagsMatch") : t("tags.noTagsYetAddThemIn")}
          </p>
        </Show>
        <Show when={props.value.length > 0}>
          <Button size="sm" variant="ghost" onClick={() => props.onChange([])}>
            {t("tags.clearTags")}
          </Button>
        </Show>
      </PopoverContent>
    </Popover>
  );
}
