import type { ModelDef } from "@tessera/core";
import { IconButton } from "@tessera/ui";
import { Drawer, DrawerBackdrop, DrawerContent, DrawerTitle } from "@ui-sdk/solid/drawer";
import { createSignal, Show } from "solid-js";
import { t } from "~/i18n";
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
    <Drawer side="end" open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DrawerBackdrop class="bg-black/30" />
      <DrawerContent class="w-[min(56rem,95vw)] max-w-none gap-0 overflow-hidden p-0 [scale:calc(1-var(--drawer-stack)*0.03)]">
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
  const breadcrumb = () => (
    <span class="hidden shrink-0 items-center gap-2.5 text-[0.8125rem] text-muted sm:flex">
      {props.model.displayName}
      <span aria-hidden="true" class="text-line">
        /
      </span>
    </span>
  );
  const closeButton = () => (
    <IconButton icon="x" variant="ghost" label={t("common.close")} onClick={close} />
  );

  return (
    <div class="flex h-full min-h-0 flex-col">
      <DrawerTitle class="sr-only">
        {t("entryDrawer.entry", { displayName: props.model.displayName })}
      </DrawerTitle>
      <div class="min-h-0 flex-1 overflow-y-auto">
        <Show
          when={entryId()}
          fallback={
            <EntryEditor
              layout="sheet"
              onLocaleChange={setLocale}
              breadcrumb={breadcrumb()}
              end={closeButton()}
              model={props.model}
              entry={null}
              locale={locale()}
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
              {(entry, loaded) => (
                <EntryEditor
                  layout="sheet"
                  onLocaleChange={setLocale}
                  breadcrumb={breadcrumb()}
                  end={closeButton()}
                  model={props.model}
                  entry={entry}
                  locale={loaded}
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
