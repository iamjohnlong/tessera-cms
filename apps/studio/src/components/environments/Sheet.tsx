import { type JSX, Portal } from "@solidjs/web";
import { Button } from "@tessera-cms/ui";
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@ui-sdk/solid/drawer";
import { Show } from "solid-js";
import { t } from "~/i18n";

/**
 * A sheet from the right that something else opens: a row's ⋯ menu or a card's button. Like
 * `FormDrawer` without its own trigger. Without `submitLabel` it only shows information. It's
 * portaled, so the card it's opened from (overflow-clip) can never clip it.
 */
export function Sheet(props: {
  title: string;
  description?: JSX.Element;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit?: () => void;
  submitLabel?: string;
  submitting?: boolean;
  submitDisabled?: boolean;
  wide?: boolean;
  children: JSX.Element;
}) {
  return (
    <Drawer side="end" open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <Portal>
        <DrawerBackdrop />
        <DrawerContent class={`${props.wide ? "w-[36rem]" : "w-[30rem]"} max-w-[92vw] gap-0 p-0`}>
          <form
            class="flex h-full min-h-0 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              props.onSubmit?.();
            }}
          >
            <header class="flex flex-col gap-1 border-b border-line px-6 py-5">
              <DrawerTitle class="text-base font-semibold tracking-tight">
                {props.title}
              </DrawerTitle>
              <Show when={props.description}>
                <DrawerDescription class="text-[0.8125rem] text-muted">
                  {props.description}
                </DrawerDescription>
              </Show>
            </header>
            <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
              {props.children}
            </div>
            <footer class="flex justify-end gap-2 border-t border-line bg-canvas/60 px-6 py-3.5">
              <DrawerClose>
                {props.submitLabel ? t("common.cancel") : t("common.close")}
              </DrawerClose>
              <Show when={props.submitLabel}>
                <Button
                  type="submit"
                  variant="solid"
                  disabled={props.submitting || props.submitDisabled}
                >
                  {props.submitLabel}
                </Button>
              </Show>
            </footer>
          </form>
        </DrawerContent>
      </Portal>
    </Drawer>
  );
}
