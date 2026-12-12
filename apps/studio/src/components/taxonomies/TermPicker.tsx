import type { JSX } from "@solidjs/web";
import { Button, Icon, IconButton } from "@tessera-cms/ui";
import { Input } from "@ui-sdk/solid/input";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/solid/popover";
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel } from "@ui-sdk/solid/tree";
import { createSignal, For, Show } from "solid-js";
import { t } from "~/i18n";
import { type TermNode, type TermTree, termName, termPathText, useTermTree } from "./terms";

/** The terms a field may take: those in its subtree (if any), and only leaves when it says so. */
export interface TermRules {
  leafOnly?: boolean | undefined;
  rootTermId?: string | undefined;
}

/** Whether a term may be picked under `rules`. */
export const isPickable = (node: TermNode, rules: TermRules): boolean =>
  (!rules.leafOnly || node.children.length === 0) &&
  (!rules.rootTermId ||
    node.term.id === rules.rootTermId ||
    node.ancestorIds.includes(rules.rootTermId));

/**
 * A searchable term tree to pick from: rows check (several) or choose (one) a term. A search
 * shows the matching terms with the branches above them opened. Terms that can't be picked
 * (branches of a leaves-only field) stay visible to reach the ones below them.
 */
export function TermTreeList(props: {
  tree: TermTree;
  locale: string;
  selected: readonly string[];
  multiple: boolean;
  rules: TermRules;
  onToggle: (termId: string) => void;
  label: string;
}) {
  const [query, setQuery] = createSignal("");
  const roots = () => {
    const root = props.rules.rootTermId ? props.tree.byId[props.rules.rootTermId] : undefined;
    return root ? [root] : props.tree.roots;
  };
  // The branches above the chosen terms start open, so the choices show.
  const [expanded, setExpanded] = createSignal<string[]>([
    ...new Set(props.selected.flatMap((id) => props.tree.byId[id]?.ancestorIds ?? [])),
    ...roots().map((node) => node.term.id),
  ]);
  const needle = () => query().trim().toLowerCase();
  const matches = (node: TermNode) =>
    termName(node.term, props.locale).toLowerCase().includes(needle()) ||
    node.term.apiId.toLowerCase().includes(needle());
  /** With a search: whether the term or a term below it matches. */
  const shows = (node: TermNode): boolean =>
    !needle() || matches(node) || node.children.some((child) => shows(child));
  const searchOpen = () =>
    needle()
      ? Object.values(props.tree.byId)
          .filter((node) => node.children.some((child) => shows(child)))
          .map((node) => node.term.id)
      : expanded();

  const rows = (nodes: TermNode[]): JSX.Element => (
    <For each={nodes.filter(shows)}>
      {(node) => {
        const pickable = () => isPickable(node, props.rules);
        const checked = () => props.selected.includes(node.term.id);
        return (
          <TreeItem
            value={node.term.id}
            branch={node.children.length > 0}
            label={termName(node.term, props.locale)}
          >
            <TreeItemLabel
              class={`flex h-8 cursor-default items-center gap-2 rounded-md pe-2 text-[0.8125rem] outline-none in-focus-visible:ring-2 in-focus-visible:ring-brand/40 hover:bg-canvas ${
                checked() ? "bg-brand-soft" : ""
              }`}
              style={{ "padding-left": `calc((var(--tree-level) - 1) * 1rem + 0.25rem)` }}
            >
              <span class="flex size-4 shrink-0 items-center justify-center">
                <Show when={node.children.length > 0}>
                  {/* ui-sdk turns the indicator a quarter while collapsed. */}
                  <TreeItemIndicator class="flex text-muted transition-[rotate]">
                    <Icon name="chevronDown" class="size-3.5" />
                  </TreeItemIndicator>
                </Show>
              </span>
              <Show
                when={pickable()}
                fallback={<span class="size-4 shrink-0" aria-hidden="true" />}
              >
                <span
                  aria-hidden="true"
                  class={`flex size-4 shrink-0 items-center justify-center border ${
                    props.multiple ? "rounded" : "rounded-full"
                  } ${
                    checked()
                      ? "border-brand bg-brand text-white dark:text-zinc-950"
                      : "border-zinc-300 bg-surface dark:border-zinc-600"
                  }`}
                >
                  <Show when={checked()}>
                    <Icon name="check" class="size-3" />
                  </Show>
                </span>
              </Show>
              <span class={`min-w-0 flex-1 truncate ${pickable() ? "" : "text-muted"}`}>
                {termName(node.term, props.locale)}
              </span>
              <Show when={node.children.length > 0}>
                <span class="text-xs text-muted tabular-nums">{node.children.length}</span>
              </Show>
            </TreeItemLabel>
            <Show when={node.children.length > 0}>
              <TreeGroup>{rows(node.children)}</TreeGroup>
            </Show>
          </TreeItem>
        );
      }}
    </For>
  );

  return (
    <div class="flex min-h-0 flex-col gap-2">
      <div class="relative">
        <Icon
          name="search"
          class="pointer-events-none absolute top-1/2 start-2.5 size-3.5 -translate-y-1/2 text-muted"
        />
        <Input
          type="search"
          aria-label={t("termPicker.searchTerms")}
          placeholder={t("termPicker.searchTerms2")}
          class="h-8 w-full ps-8 text-[0.8125rem]"
          value={query()}
          onValueChange={setQuery}
        />
      </div>
      <Show
        when={roots().some(shows)}
        fallback={
          <p class="m-0 px-2 py-6 text-center text-xs text-muted">
            {needle()
              ? t("termPicker.noTermsMatch", { query: query().trim() })
              : t("termPicker.thisTaxonomyHasNoTermsYet")}
          </p>
        }
      >
        <div class="max-h-72 min-h-0 overflow-y-auto">
          <Tree
            aria-label={props.label}
            mode="none"
            expandOnPress={false}
            expanded={searchOpen()}
            onExpandedChange={(next) => {
              if (!needle()) setExpanded(next);
            }}
            onAction={(termId) => {
              const node = props.tree.byId[termId];
              if (node && isPickable(node, props.rules)) props.onToggle(termId);
            }}
          >
            {rows(roots())}
          </Tree>
        </div>
      </Show>
    </div>
  );
}

/**
 * Picks terms of a taxonomy in a popover: several (checkboxes, applied as they're checked) or
 * one (choosing closes it). `trigger` is the popover button's content.
 */
export function TermPicker(props: {
  taxonomyId: string;
  locale: string;
  value: readonly string[];
  multiple: boolean;
  rules?: TermRules;
  onChange: (termIds: string[]) => void;
  label: string;
  trigger: JSX.Element;
  triggerClass?: string;
  triggerSize?: "sm";
  triggerVariant?: "ghost";
  disabled?: boolean;
}) {
  const tree = useTermTree(() => props.taxonomyId);
  const [open, setOpen] = createSignal(false);
  const toggle = (termId: string) => {
    if (!props.multiple) {
      props.onChange([termId]);
      setOpen(false);
      return;
    }
    props.onChange(
      props.value.includes(termId)
        ? props.value.filter((id) => id !== termId)
        : [...props.value, termId],
    );
  };
  return (
    <Popover open={open()} onOpenChange={setOpen}>
      <PopoverTrigger
        data-size={props.triggerSize}
        data-variant={props.triggerVariant}
        class={props.triggerClass ?? "w-auto shrink-0 whitespace-nowrap"}
        aria-label={props.label}
        disabled={props.disabled}
      >
        {props.trigger}
      </PopoverTrigger>
      <PopoverContent class="flex max-h-[70dvh] w-80 flex-col gap-2 p-2.5">
        <PopoverTitle class="px-1 pt-0.5 text-[0.8125rem] font-semibold">
          {props.label}
        </PopoverTitle>
        <Show
          when={tree()}
          fallback={<p class="m-0 px-1 py-4 text-xs text-muted">{t("termPicker.loadingTerms")}</p>}
        >
          {(current) => (
            <TermTreeList
              tree={current()}
              locale={props.locale}
              selected={props.value}
              multiple={props.multiple}
              rules={props.rules ?? {}}
              onToggle={toggle}
              label={props.label}
            />
          )}
        </Show>
        <Show when={props.multiple}>
          <div class="flex items-center justify-between border-t border-line px-1 pt-2">
            <span class="text-xs text-muted">
              {t("termPicker.selected", { count: props.value.length })}
            </span>
            <Button size="sm" variant="solid" onClick={() => setOpen(false)}>
              {t("common.done")}
            </Button>
          </div>
        </Show>
      </PopoverContent>
    </Popover>
  );
}

/**
 * One term (or none) as a form field: a button showing the chosen term's path that opens the
 * picker, and a clear button.
 */
export function TermSelectField(props: {
  label: string;
  description?: string;
  placeholder: string;
  taxonomyId: string;
  locale: string;
  value: string | null;
  onChange: (termId: string | null) => void;
  rules?: TermRules;
}) {
  const tree = useTermTree(() => props.taxonomyId);
  const path = () => {
    const current = tree();
    return props.value && current ? termPathText(current, props.value, props.locale) : null;
  };
  return (
    <div class="flex min-w-0 flex-col gap-1.5">
      <span class="text-[0.8125rem] font-medium">{props.label}</span>
      <div class="flex min-w-0 items-center gap-1.5">
        <TermPicker
          taxonomyId={props.taxonomyId}
          locale={props.locale}
          value={props.value ? [props.value] : []}
          multiple={false}
          {...(props.rules ? { rules: props.rules } : {})}
          onChange={(ids) => props.onChange(ids[0] ?? null)}
          label={props.label}
          triggerClass="min-w-0 flex-1 justify-start"
          trigger={
            <>
              <Icon name="tag" class="size-3.5 shrink-0 text-muted" />
              <span class={`min-w-0 truncate ${path() ? "" : "text-muted"}`}>
                {path() ?? props.placeholder}
              </span>
              <Icon name="chevronsUpDown" class="ms-auto size-3.5 shrink-0 text-muted" />
            </>
          }
        />
        <Show when={props.value}>
          <IconButton
            icon="x"
            variant="ghost"
            size="sm"
            label={t("termPicker.clear", { label: props.label.toLowerCase() })}
            onClick={() => props.onChange(null)}
          />
        </Show>
      </div>
      <Show when={props.description}>
        <p class="m-0 text-xs text-muted">{props.description}</p>
      </Show>
    </div>
  );
}
