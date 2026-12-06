import type { JSX } from "@solidjs/web";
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

/**
 * A form in a sheet that slides in from the right: a trigger button, a fixed header and footer,
 * and a scrolling body. The caller owns `open` so it can close the sheet after a successful submit.
 */
export function FormDrawer(props: {
  trigger: string;
  /** Accessible name for the trigger when its text is ambiguous, e.g. "Edit" in a table row. */
  triggerLabel?: string;
  triggerVariant?: "solid" | "outline";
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
    <Drawer side="right" open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DrawerTrigger
        data-variant={props.triggerVariant === "outline" ? undefined : "solid"}
        aria-label={props.triggerLabel}
      >
        {props.trigger}
      </DrawerTrigger>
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
            <DrawerTitle>{props.title}</DrawerTitle>
            {props.description ? (
              <DrawerDescription class="text-sm text-muted">{props.description}</DrawerDescription>
            ) : null}
          </header>
          <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-5">
            {props.children}
          </div>
          <footer class="flex justify-end gap-2 border-t border-line px-6 py-4">
            <DrawerClose>Cancel</DrawerClose>
            <Button type="submit" variant="solid" disabled={props.submitting}>
              {props.submitLabel}
            </Button>
          </footer>
        </form>
      </DrawerContent>
    </Drawer>
  );
}
