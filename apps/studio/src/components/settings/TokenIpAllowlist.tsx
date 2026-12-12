import { useConvexMutation } from "@tessera-cms/convex-solid";
import { normalizeIpAllowlist } from "@tessera-cms/core";
import { Button, TextAreaField } from "@tessera-cms/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, Show } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";

/**
 * IP allowlists of API tokens (SEC-05): the addresses and CIDR ranges a token may be used from,
 * one per line in a text box. The server normalizes and enforces them (lib/tokenIp.ts); the
 * Studio checks the syntax as you type.
 */

const description = () => t("tokenIpAllowlist.description");

/** The text box's entries; commas separate them too. */
export const ipAllowlistEntries = (text: string) =>
  text
    .split(/[\n,]/)
    .map((line) => line.trim())
    .filter(Boolean);

/** The message for entries that aren't addresses or ranges, or undefined. */
export function ipAllowlistError(text: string): string | undefined {
  const result = normalizeIpAllowlist(ipAllowlistEntries(text));
  return result.ok
    ? undefined
    : t("tokenIpAllowlist.notAnIpAddressOrCidr", { invalid: result.invalid.join(", ") });
}

export function IpAllowlistField(props: {
  value: string;
  onValueChange: (value: string) => void;
  error?: string | undefined;
}) {
  return (
    <TextAreaField
      label={t("tokenIpAllowlist.ipAllowlist")}
      description={description()}
      rows={3}
      value={props.value}
      onValueChange={(value) => props.onValueChange(value)}
      error={props.error ?? ipAllowlistError(props.value)}
    />
  );
}

export interface RestrictableToken {
  _id: Id<"apiTokens">;
  name: string;
  ipAllowlist?: string[] | undefined;
}

/** Edits an existing token's allowlist; open while `token` is set. */
export function IpAllowlistDialog(props: { token: RestrictableToken | null; onClose: () => void }) {
  return (
    <Dialog open={props.token !== null} onOpenChange={(open) => !open && props.onClose()}>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-lg">
        <Show when={props.token}>
          {(token) => <IpAllowlistForm token={token()} onClose={() => props.onClose()} />}
        </Show>
      </DialogContent>
    </Dialog>
  );
}

function IpAllowlistForm(props: { token: RestrictableToken; onClose: () => void }) {
  const save = useConvexMutation(api.apiTokens.setIpAllowlist);
  // The form edits a copy of the list the dialog opened with.
  const [text, setText] = createSignal((props.token.ipAllowlist ?? []).join("\n"));
  const [error, setError] = createSignal<string | undefined>(undefined);
  const [saving, setSaving] = createSignal(false);

  const submit = async () => {
    if (ipAllowlistError(text())) return;
    setSaving(true);
    setError(undefined);
    try {
      const saved = await save({
        tokenId: props.token._id,
        ipAllowlist: ipAllowlistEntries(text()),
      });
      toast(
        saved.length > 0
          ? t("tokenIpAllowlist.ipAllowlistSaved")
          : t("tokenIpAllowlist.tokenUsableFromAnyAddress"),
        {
          description: props.token.name,
        },
      );
      props.onClose();
    } catch (cause) {
      setError(toAppError(cause).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      class="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div class="flex flex-col gap-1.5">
        <DialogTitle class="text-base font-semibold">
          {t("tokenIpAllowlist.restrict", { name: props.token.name })}
        </DialogTitle>
        <DialogDescription class="text-[0.8125rem] text-muted">
          {t("tokenIpAllowlist.chooseWhereRequestsWithThisToken")}
        </DialogDescription>
      </div>
      <IpAllowlistField value={text()} onValueChange={setText} error={error()} />
      <div class="flex justify-end gap-2">
        <DialogClose>{t("common.cancel")}</DialogClose>
        <Button type="submit" variant="solid" disabled={saving()}>
          {t("common.save")}
        </Button>
      </div>
    </form>
  );
}
