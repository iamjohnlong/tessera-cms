import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { convexQuery } from "@tessera/convex-solid";
import { Icon, type IconName } from "@tessera/ui";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandList,
} from "@ui-sdk/solid/command";
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogShortcut,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { createEffect, createMemo, createSignal, For, Loading, Show } from "solid-js";
import { api, type Id } from "~/lib/convex";
import { recentEntries } from "~/lib/recent";
import { useWorkspace } from "~/lib/workspace";

const SEARCH_DELAY_MS = 200;

/** Where a command goes: a Studio page, or an entry. */
type Target =
  | { page: "schema" | "playground" | "assets" | "settings" }
  | { page: "list" | "new"; modelApiId: string }
  | { page: "entry"; modelApiId: string; entryId: string };

interface PageCommand {
  value: string;
  label: string;
  icon: IconName;
  keywords: string[];
  target: Target;
}

/**
 * The command menu (mod+K): jump to a page, a model's entries, a new entry, or any entry by
 * title or text; starred and recently opened entries show before typing.
 */
export function CommandMenu() {
  const [open, setOpen] = createSignal(false);
  return (
    <Dialog open={open()} onOpenChange={setOpen}>
      <DialogTrigger
        shortcut="mod+k"
        class="flex h-8 items-center gap-2 rounded-md border border-line px-2 text-sm text-muted"
      >
        <Icon name="search" />
        <span>Search…</span>
        <DialogShortcut class="rounded border border-line px-1 font-mono text-xs" />
      </DialogTrigger>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-xl p-0">
        <DialogTitle class="sr-only">Command menu</DialogTitle>
        {/* Created when the menu opens, so each opening starts from an empty search. */}
        <Show when={open()}>
          <CommandBody onDone={() => setOpen(false)} />
        </Show>
      </DialogContent>
    </Dialog>
  );
}

function CommandBody(props: { onDone: () => void }) {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const can = (permission: string) => workspace().permissions.some((held) => held === permission);
  const [text, setText] = createSignal("");
  const [query, setQuery] = createSignal("");
  // Entry results arrive after typing pauses; the best one takes the highlight, so Enter opens it.
  const [highlighted, setHighlighted] = createSignal<string | null>(null);
  createEffect(text, (value) => {
    const timer = window.setTimeout(() => setQuery(value.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  });

  const models = () => workspace().snapshot.models.filter((model) => model.kind !== "component");
  const pages = createMemo((): PageCommand[] => [
    ...models().map(
      (model): PageCommand => ({
        value: `list:${model.apiId}`,
        label: model.displayName,
        icon: "fileText",
        keywords: [model.apiId, model.pluralApiId, "content", "entries"],
        target: { page: "list", modelApiId: model.apiId },
      }),
    ),
    // A singleton has one entry, opened from its list.
    ...(can("content:create")
      ? models()
          .filter((model) => model.kind === "model")
          .map(
            (model): PageCommand => ({
              value: `new:${model.apiId}`,
              label: `New ${model.displayName}`,
              icon: "plus",
              keywords: ["create", "add", model.apiId],
              target: { page: "new", modelApiId: model.apiId },
            }),
          )
      : []),
    {
      value: "go:schema",
      label: "Schema",
      icon: "database",
      keywords: ["models", "fields"],
      target: { page: "schema" },
    },
    {
      value: "go:assets",
      label: "Assets",
      icon: "image",
      keywords: ["media", "files", "images"],
      target: { page: "assets" },
    },
    {
      value: "go:playground",
      label: "API playground",
      icon: "terminal",
      keywords: ["graphql", "query"],
      target: { page: "playground" },
    },
    {
      value: "go:settings",
      label: "Settings",
      icon: "settings",
      keywords: ["members", "roles", "tokens", "locales", "webhooks"],
      target: { page: "settings" },
    },
  ]);
  const matching = () => {
    const needle = text().trim().toLowerCase();
    return needle
      ? pages().filter((command) =>
          [command.label, ...command.keywords].some((word) => word.toLowerCase().includes(needle)),
        )
      : pages();
  };

  const go = (target: Target) => {
    const slug = workspace().project.slug;
    const env = workspace().environment.apiId;
    props.onDone();
    switch (target.page) {
      case "list":
        return navigate({
          to: "/projects/$slug/content/$modelApiId",
          params: { slug, modelApiId: target.modelApiId },
          search: { env },
        });
      case "new":
      case "entry":
        return navigate({
          to: "/projects/$slug/content/$modelApiId/$entryId",
          params: {
            slug,
            modelApiId: target.modelApiId,
            entryId: "entryId" in target ? target.entryId : "new",
          },
          search: { env },
        });
      default:
        return navigate({
          to: `/projects/$slug/${target.page}`,
          params: { slug },
          search: { env },
        });
    }
  };
  // Commands are found by value when they run, wherever their group rendered them.
  const targets = new Map<string, Target>();
  const remember = (value: string, target: Target) => {
    targets.set(value, target);
    return value;
  };

  return (
    <Command
      class="flex w-full flex-col"
      filter={false}
      value={highlighted()}
      onValueChange={setHighlighted}
      onQueryChange={(value) => setText(value)}
      onAction={(value) => {
        const target = targets.get(value) ?? pages().find((c) => c.value === value)?.target;
        if (target) void go(target);
      }}
    >
      <div class="flex items-center gap-2 border-b border-line px-3">
        <Icon name="search" class="size-4 text-muted" />
        <CommandInput
          aria-label="Search the project"
          placeholder="Search entries, or jump to a page…"
          class="h-12 flex-1 bg-transparent text-sm outline-none"
        />
      </div>
      <CommandList class="max-h-[60vh] overflow-y-auto p-2">
        <Show
          when={query()}
          fallback={
            <Loading>
              <SavedEntries remember={remember} />
            </Loading>
          }
        >
          {(current) => (
            <Loading fallback={<p class="px-2 py-1.5 text-xs text-muted">Searching entries…</p>}>
              <FoundEntries text={current()} remember={remember} onResults={setHighlighted} />
            </Loading>
          )}
        </Show>
        <Show when={matching().length > 0}>
          <CommandGroup>
            <CommandGroupLabel class={GROUP_LABEL}>Go to</CommandGroupLabel>
            <For each={matching()}>
              {(command) => (
                <CommandItem value={command.value} class={ITEM}>
                  <CommandItemIcon>
                    <Icon name={command.icon} class="size-4 text-muted" />
                  </CommandItemIcon>
                  {command.label}
                </CommandItem>
              )}
            </For>
          </CommandGroup>
        </Show>
      </CommandList>
      <CommandEmpty class="px-4 py-6 text-center text-sm text-muted">
        Nothing matches “{text()}”.
      </CommandEmpty>
    </Command>
  );
}

const GROUP_LABEL = "px-2 pt-2 pb-1 text-xs font-medium text-muted";
const ITEM =
  "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm data-[highlighted]:bg-slate-100 dark:data-[highlighted]:bg-slate-800";

type Remember = (value: string, target: Target) => string;

interface Summary {
  id: Id<"entries">;
  modelApiId: string;
  title: string | null;
}

function EntryItems(props: {
  label: string;
  icon: IconName;
  entries: Summary[];
  remember: Remember;
  prefix: string;
}) {
  const workspace = useWorkspace();
  const modelName = (apiId: string) =>
    workspace().snapshot.models.find((model) => model.apiId === apiId)?.displayName ?? apiId;
  return (
    <Show when={props.entries.length > 0}>
      <CommandGroup>
        <CommandGroupLabel class={GROUP_LABEL}>{props.label}</CommandGroupLabel>
        <For each={props.entries}>
          {(entry) => (
            <CommandItem
              value={props.remember(`${props.prefix}:${entry.id}`, {
                page: "entry",
                modelApiId: entry.modelApiId,
                entryId: entry.id,
              })}
              label={entry.title ?? "Untitled"}
              class={ITEM}
            >
              <CommandItemIcon>
                <Icon name={props.icon} class="size-4 text-muted" />
              </CommandItemIcon>
              <span class="min-w-0 flex-1 truncate">{entry.title ?? "Untitled"}</span>
              <span class="text-xs text-muted">{modelName(entry.modelApiId)}</span>
            </CommandItem>
          )}
        </For>
      </CommandGroup>
    </Show>
  );
}

/** Starred entries, then recently opened ones, while the search is empty. */
function SavedEntries(props: { remember: Remember }) {
  const workspace = useWorkspace();
  const favorites = useQuery(() =>
    convexQuery(api.favorites.list, { environmentId: workspace().environment._id }),
  );
  // The summaries query needs the starred ids, so it's created once they've loaded.
  return (
    <Show when={favorites.data}>
      {(starred) => <SavedEntryList starred={starred()} remember={props.remember} />}
    </Show>
  );
}

function SavedEntryList(props: { starred: readonly Id<"entries">[]; remember: Remember }) {
  const workspace = useWorkspace();
  const recent = recentEntries(workspace().environment._id).filter(
    (id) => !props.starred.includes(id),
  );
  const summaries = useQuery(() =>
    convexQuery(api.entries.summaries, {
      environmentId: workspace().environment._id,
      entryIds: [...props.starred, ...recent],
      locale: workspace().environment.defaultLocale,
    }),
  );
  const pick = (ids: readonly Id<"entries">[]) => {
    const byId = new Map(
      summaries.data.filter((summary) => summary !== null).map((summary) => [summary.id, summary]),
    );
    return ids
      .map((id) => byId.get(id as Id<"entries">))
      .filter((summary) => summary !== undefined);
  };
  return (
    <>
      <EntryItems
        label="Starred"
        icon="star"
        prefix="starred"
        entries={pick(props.starred)}
        remember={props.remember}
      />
      <EntryItems
        label="Recent"
        icon="clock"
        prefix="recent"
        entries={pick(recent)}
        remember={props.remember}
      />
    </>
  );
}

/** Entries whose title or searchable text matches, across every model. */
function FoundEntries(props: {
  text: string;
  remember: Remember;
  /** Called with the best result's command value when results arrive. */
  onResults: (value: string) => void;
}) {
  const workspace = useWorkspace();
  const results = useQuery(() =>
    convexQuery(api.entries.pick, {
      environmentId: workspace().environment._id,
      modelIds: workspace()
        .snapshot.models.filter((model) => model.kind !== "component")
        .map((model) => model.id),
      locale: workspace().environment.defaultLocale,
      text: props.text,
    }),
  );
  createEffect(
    () => results.data[0]?.id,
    (first) => {
      if (first) props.onResults(`found:${first}`);
    },
  );
  return (
    <EntryItems
      label="Entries"
      icon="fileText"
      prefix="found"
      entries={results.data}
      remember={props.remember}
    />
  );
}
