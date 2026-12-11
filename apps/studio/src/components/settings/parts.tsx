import type { JSX } from "@solidjs/web";
import { Badge, Icon, IconButton, Skeleton } from "@tessera/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  type AlertDialogController,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/solid/alert-dialog";
import { Menu, MenuContent, MenuTrigger } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { For, Show } from "solid-js";
import { t } from "~/i18n";

/** A settings section: its heading, what it's for and its main action, then its cards. */
export function SettingsSection(props: {
  id: string;
  title: string;
  description: JSX.Element;
  actions?: JSX.Element;
  children: JSX.Element;
}) {
  return (
    <section id={props.id} class="flex flex-col gap-5" aria-labelledby={`${props.id}-heading`}>
      <header class="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div class="flex min-w-0 flex-col gap-1">
          <h2 id={`${props.id}-heading`} class="text-lg leading-7 font-semibold tracking-tight">
            {props.title}
          </h2>
          <p class="max-w-2xl text-[0.8125rem] leading-5 text-muted">{props.description}</p>
        </div>
        <Show when={props.actions}>
          <div class="flex shrink-0 flex-wrap items-center gap-2">{props.actions}</div>
        </Show>
      </header>
      {props.children}
    </section>
  );
}

/** Marks a section the caller may see but not change; `permission` is what changing it needs. */
export function ViewOnlyBadge(props: { permission: string }) {
  return (
    <span
      title={t("settingsParts.changingThisNeedsThePermission", { permission: props.permission })}
    >
      <Badge>
        <Icon name="eye" class="size-3" />
        {t("settingsParts.viewOnly")}
      </Badge>
    </span>
  );
}

/**
 * A label and its value, as one row of a `<dl>` inside a flush card. The value moves under the
 * label once the row is too narrow for both, whatever the viewport (cards sit in columns of any width).
 */
export function DetailRow(props: { label: string; children: JSX.Element }) {
  return (
    <div class="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
      <dt class="w-44 shrink-0 text-[0.8125rem] text-muted">{props.label}</dt>
      <dd class="m-0 flex min-h-7 min-w-0 flex-[1_1_14rem] items-center gap-1.5 text-sm">
        {props.children}
      </dd>
    </div>
  );
}

/** Classes for a row's secondary actions: shown on hover or focus, always on touch screens. */
export const REVEAL_ON_HOVER =
  "opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100";

/** A row's overflow menu (⋯); destructive actions live here. */
export function RowMenu(props: { label: string; children: JSX.Element }) {
  return (
    <Menu>
      <MenuTrigger
        aria-label={props.label}
        title={props.label}
        data-variant="ghost"
        data-size="sm"
        data-icon-only=""
      >
        <Icon name="ellipsis" class="size-4" />
      </MenuTrigger>
      <MenuContent align="end" class="min-w-44">
        {props.children}
      </MenuContent>
    </Menu>
  );
}

/** An icon button that copies `value` to the clipboard. */
export function CopyButton(props: { value: string; label: string; copied?: string }) {
  return (
    <IconButton
      icon="copy"
      label={props.label}
      variant="ghost"
      size="sm"
      onClick={() => {
        void navigator.clipboard.writeText(props.value);
        toast(props.copied ?? t("settingsParts.copied"));
      }}
    />
  );
}

/** A monospaced value, like a token prefix, URL or code. */
export function Mono(props: { children: JSX.Element; title?: string; class?: string }) {
  return (
    <code
      title={props.title}
      class={`rounded-md border border-line bg-canvas px-1.5 py-0.5 font-mono text-xs text-ink ${props.class ?? ""}`}
    >
      {props.children}
    </code>
  );
}

/** Placeholder rows while a card's list loads. */
export function RowsSkeleton(props: { rows?: number }) {
  return (
    <div class="flex flex-col divide-y divide-line" aria-hidden="true">
      <For each={Array.from({ length: props.rows ?? 3 })}>
        {() => (
          <div class="flex items-center gap-4 px-4 py-3.5">
            <Skeleton class="h-3.5 w-32 opacity-20" />
            <Skeleton class="h-3.5 flex-1 opacity-10" />
            <Skeleton class="h-3.5 w-16 opacity-10" />
          </div>
        )}
      </For>
    </div>
  );
}

/** A titled group of fields in a drawer form; groups after the first are divided by a rule. */
export function FormGroup(props: { title: string; description?: string; children: JSX.Element }) {
  return (
    <div class="border-t border-line pt-5 first:border-t-0 first:pt-0">
      <fieldset class="m-0 min-w-0 border-0 p-0">
        <legend class="mb-4 flex flex-col gap-0.5 p-0">
          <span class="text-sm font-semibold">{props.title}</span>
          <Show when={props.description}>
            <span class="text-xs text-muted">{props.description}</span>
          </Show>
        </legend>
        <div class="flex flex-col gap-4">{props.children}</div>
      </fieldset>
    </div>
  );
}

/** An error that isn't tied to one field, at the end of a drawer form. */
export function FormError(props: { message: string | null }) {
  return (
    <Show when={props.message}>
      <p
        role="alert"
        class="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[0.8125rem] text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
      >
        {props.message}
      </p>
    </Show>
  );
}

/** What a confirmation asks: the title, the consequence and the destructive button's label. */
export interface Confirmation {
  title: string;
  description: string;
  action: string;
}

/** The one alert dialog a section's `createConfirm<Confirmation>()` opens. */
export function ConfirmDialog(props: { controller: AlertDialogController<Confirmation> }) {
  return (
    <AlertDialog controller={props.controller}>
      <AlertDialogBackdrop />
      <AlertDialogContent<Confirmation> class="w-full max-w-md">
        {(state) => (
          <div class="flex flex-col gap-4">
            <div class="flex flex-col gap-1.5">
              <AlertDialogTitle class="text-base font-semibold">
                {state.payload?.title}
              </AlertDialogTitle>
              <AlertDialogDescription class="text-[0.8125rem] text-muted">
                {state.payload?.description}
              </AlertDialogDescription>
            </div>
            <div class="flex justify-end gap-2">
              <AlertDialogClose>{t("common.cancel")}</AlertDialogClose>
              <AlertDialogClose data-variant="destructive" value="confirm">
                {state.payload?.action}
              </AlertDialogClose>
            </div>
          </div>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
