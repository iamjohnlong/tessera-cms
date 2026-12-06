import type { ModelDef } from "@tessera/core";
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
} from "@ui-sdk/solid/drawer";
import { createSignal, Show } from "solid-js";
import type { Id } from "~/lib/convex";
import { EntryEditor, EntryLoader } from "./EntryEditor";

/**
 * Edits a referenced entry without leaving the page: a sheet from the right holding the same
 * editor as the entry page. Opened from inside another sheet, it stacks on top of it. With
 * `entryId` null it creates an entry of `model` and reports it through `onCreated`.
 */
export function EntryDrawer(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  model: ModelDef;
  entryId: Id<"entries"> | null;
  locale: string;
  onCreated: (entryId: Id<"entries">) => void;
  onDeleted: (entryId: Id<"entries">) => void;
}) {
  return (
    <Drawer side="right" open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DrawerBackdrop class="bg-black/30" />
      <DrawerContent class="w-[min(56rem,95vw)] max-w-none gap-0 p-0 [scale:calc(1-var(--drawer-stack)*0.03)]">
        <DrawerBody {...props} />
      </DrawerContent>
    </Drawer>
  );
}

/** Created when the sheet opens; remembers a new entry once it's saved. */
function DrawerBody(props: Parameters<typeof EntryDrawer>[0]) {
  const [entryId, setEntryId] = createSignal(props.entryId);
  const [locale, setLocale] = createSignal(props.locale);
  const close = () => props.onOpenChange(false);

  return (
    <div class="flex h-full min-h-0 flex-col">
      <DrawerTitle class="sr-only">{props.model.displayName} entry</DrawerTitle>
      <div class="min-h-0 flex-1 overflow-y-auto p-6">
        <Show
          when={entryId()}
          fallback={
            <EntryEditor
              onLocaleChange={setLocale}
              actions={<DrawerClose>Close</DrawerClose>}
              model={props.model}
              entry={null}
              locale={locale()}
              breadcrumb={<span class="text-sm text-muted">{props.model.displayName} /</span>}
              onCreated={(id) => {
                props.onCreated(id);
                setEntryId(id);
              }}
              onDeleted={close}
            />
          }
        >
          {(id) => (
            <EntryLoader entryId={id()} locale={locale()}>
              {(entry) => (
                <EntryEditor
                  onLocaleChange={setLocale}
                  actions={<DrawerClose>Close</DrawerClose>}
                  model={props.model}
                  entry={entry}
                  locale={entry.locale}
                  breadcrumb={<span class="text-sm text-muted">{props.model.displayName} /</span>}
                  onCreated={() => undefined}
                  onDeleted={() => {
                    props.onDeleted(id());
                    close();
                  }}
                />
              )}
            </EntryLoader>
          )}
        </Show>
      </div>
    </div>
  );
}
