import { type JSX, Portal } from "@solidjs/web";
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/solid/drawer";
import { Button } from "./display";
import { uiStrings } from "./i18n";

/**
 * A form in a sheet that slides in from the right: a trigger button, a fixed header and footer,
 * and a scrolling body. The caller owns `open` so it can close the sheet after a successful submit.
 * The sheet renders at the end of the page (`Portal`), so a clipping or containing ancestor of
 * the trigger (a Card, a table scroller) never holds it.
 */
export function FormDrawer(props: {
  trigger: string;
  /** Accessible name for the trigger when its text is ambiguous, e.g. "Edit" in a table row. */
  triggerLabel?: string;
  triggerVariant?: "solid" | "outline" | "ghost";
  triggerSize?: "sm" | "md";
  title: string;
  description?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  submitLabel: string;
  submitting: boolean;
  children: JSX.Element;
}) {
  return (
    <Drawer side="end" open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DrawerTrigger
        data-variant={
          props.triggerVariant === "outline" ? undefined : (props.triggerVariant ?? "solid")
        }
        data-size={props.triggerSize === "sm" ? "sm" : undefined}
        aria-label={props.triggerLabel}
      >
        {props.trigger}
      </DrawerTrigger>
      <Portal>
        <DrawerBackdrop />
        <DrawerContent class="w-[30rem] max-w-[90vw] gap-0 p-0">
          <form
            class="flex h-full min-h-0 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              props.onSubmit();
            }}
          >
            <header class="flex flex-col gap-1 border-b border-line px-6 py-5">
              <DrawerTitle class="text-base font-semibold tracking-tight">
                {props.title}
              </DrawerTitle>
              {props.description ? (
                <DrawerDescription class="text-[0.8125rem] text-muted">
                  {props.description}
                </DrawerDescription>
              ) : null}
            </header>
            <div class="relative flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
              {props.children}
            </div>
            <footer class="flex justify-end gap-2 border-t border-line bg-canvas/60 px-6 py-3.5">
              <DrawerClose>{uiStrings().cancel}</DrawerClose>
              <Button type="submit" variant="solid" disabled={props.submitting}>
                {props.submitLabel}
              </Button>
            </footer>
          </form>
        </DrawerContent>
      </Portal>
    </Drawer>
  );
}
