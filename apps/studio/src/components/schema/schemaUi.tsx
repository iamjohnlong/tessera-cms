import type { JSX } from "@solidjs/web";
import type { FieldType } from "@tessera-cms/core";
import { Button, Icon } from "@tessera-cms/ui";
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/solid/drawer";
import { toast } from "@ui-sdk/solid/toast";
import { Show } from "solid-js";
import { t } from "~/i18n";
import { TYPE_META, TYPE_TONES } from "./labels";

/** A field type's icon on its colour, the same everywhere a type appears. */
export function TypeChip(props: { type: FieldType; size?: "sm" | "md" }) {
  const meta = () => TYPE_META[props.type];
  return (
    <span
      aria-hidden="true"
      class={`inline-flex shrink-0 items-center justify-center rounded-md ring-1 ring-inset ${TYPE_TONES[meta().tone]} ${props.size === "md" ? "size-9 [&>svg]:size-[18px]" : "size-7 [&>svg]:size-3.5"}`}
    >
      <Icon name={meta().icon} />
    </span>
  );
}

/** An API ID in mono that copies itself on click. */
export function CopyValue(props: { value: string; label: string }) {
  return (
    <button
      type="button"
      aria-label={t("schemaUi.copy", { label: props.label, value: props.value })}
      title={t("schemaUi.copy2", { label: props.label })}
      class="group/copy inline-flex items-center gap-1.5 rounded-md border border-line bg-canvas/60 px-1.5 py-0.5 font-mono text-xs text-ink transition-colors hover:border-zinc-300 hover:bg-surface dark:hover:border-zinc-700"
      onClick={() => {
        void navigator.clipboard.writeText(props.value);
        toast(t("schemaUi.copied", { value: props.value }));
      }}
    >
      {props.value}
      <Icon name="copy" class="size-3 text-muted opacity-60 group-hover/copy:opacity-100" />
    </button>
  );
}

/** A titled group of form controls in a drawer. */
export function FormSection(props: { title: string; description?: string; children: JSX.Element }) {
  return (
    <section class="flex flex-col gap-3 border-t border-line pt-5 first:border-t-0 first:pt-0">
      <div class="flex flex-col gap-0.5">
        <h3 class="text-[0.8125rem] font-semibold">{props.title}</h3>
        <Show when={props.description}>
          <p class="text-xs text-muted">{props.description}</p>
        </Show>
      </div>
      {props.children}
    </section>
  );
}

/**
 * A schema form in a sheet from the right. Like `FormDrawer`, but the trigger can be an icon
 * button or hidden in a row's hover actions, and `triggerRef` lets the row open it on click.
 */
export function SchemaDrawer(props: {
  trigger: JSX.Element;
  triggerLabel?: string;
  triggerVariant?: "solid" | "outline" | "ghost";
  triggerSize?: "sm";
  triggerIconOnly?: boolean;
  triggerClass?: string;
  triggerRef?: (element: HTMLButtonElement) => void;
  title: string;
  description?: JSX.Element;
  icon?: JSX.Element;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  submitLabel: string;
  submitting: boolean;
  submitDisabled?: boolean;
  wide?: boolean;
  children: JSX.Element;
}) {
  return (
    <Drawer side="end" open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DrawerTrigger
        ref={(element: HTMLButtonElement) => props.triggerRef?.(element)}
        data-variant={props.triggerVariant === "outline" ? undefined : props.triggerVariant}
        data-size={props.triggerSize}
        data-icon-only={props.triggerIconOnly ? "" : undefined}
        aria-label={props.triggerLabel}
        title={props.triggerIconOnly ? props.triggerLabel : undefined}
        class={props.triggerClass}
      >
        {props.trigger}
      </DrawerTrigger>
      <DrawerBackdrop />
      <DrawerContent
        class={`${props.wide ? "w-[36rem]" : "w-[30rem]"} max-w-[92vw] gap-0 p-0 max-h-none`}
      >
        <form
          class="flex h-full min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            props.onSubmit();
          }}
        >
          <header class="flex items-start gap-3 border-b border-line px-6 py-5">
            {props.icon}
            <div class="flex min-w-0 flex-col gap-0.5">
              <DrawerTitle class="text-[0.9375rem] font-semibold">{props.title}</DrawerTitle>
              <Show when={props.description}>
                <DrawerDescription class="text-[0.8125rem] text-muted">
                  {props.description}
                </DrawerDescription>
              </Show>
            </div>
          </header>
          <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
            {props.children}
          </div>
          <footer class="flex justify-end gap-2 border-t border-line bg-canvas/50 px-6 py-3.5">
            <DrawerClose>{t("common.cancel")}</DrawerClose>
            <Button
              type="submit"
              variant="solid"
              disabled={props.submitting || props.submitDisabled}
            >
              {props.submitLabel}
            </Button>
          </footer>
        </form>
      </DrawerContent>
    </Drawer>
  );
}
