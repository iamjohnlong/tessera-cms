import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Card, Skeleton } from "@tessera-cms/ui";
import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/solid/radio";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading } from "solid-js";
import { SettingsSection } from "~/components/settings/parts";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";

type Signups = "invite" | "open";

const OPTIONS: { value: Signups; label: string; description: string }[] = [
  {
    value: "invite",
    get label() {
      return t("signupsSection.inviteOnly");
    },
    get description() {
      return t("signupsSection.newAccountsComeFromProjectInvitations");
    },
  },
  {
    value: "open",
    get label() {
      return t("signupsSection.open");
    },
    get description() {
      return t("signupsSection.anyoneWhoReachesTheStudioCan");
    },
  },
];

/** Who may create an account (docs/AUTH.md, "Sign-up policy"). Owners and admins see this page. */
export function SignupsSection() {
  return (
    <SettingsSection
      id="signups"
      title={t("signupsSection.signUps")}
      description={t("signupsSection.chooseWhoCanCreateAnAccount")}
    >
      <Loading fallback={<Skeleton class="h-32 w-full" />}>
        <SignupsChoice />
      </Loading>
    </SettingsSection>
  );
}

function SignupsChoice() {
  const policy = useQuery(() => convexQuery(api.instance.signupPolicy, {}));
  const setPolicy = useConvexMutation(api.instance.setSignupPolicy);
  const [saving, setSaving] = createSignal(false);

  const choose = async (signups: Signups) => {
    if (signups === policy.data.signups) return;
    setSaving(true);
    try {
      await setPolicy({ signups });
      toast(
        signups === "open"
          ? t("signupsSection.signUpsAreOpen")
          : t("signupsSection.signUpsAreInviteOnly"),
      );
    } catch (error) {
      toast(t("signupsSection.couldntChangeSignUps"), { description: toAppError(error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card class="p-4">
      <RadioGroup<Signups>
        aria-label={t("signupsSection.signUps")}
        value={policy.data.signups}
        disabled={saving()}
        onValueChange={(value) => {
          if (value) void choose(value);
        }}
        class="flex flex-col gap-2"
      >
        <For each={OPTIONS}>
          {(option) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: the ui-sdk Radio inside is the control
            <label class="flex cursor-pointer items-start gap-3 rounded-lg border border-line px-3 py-2.5 transition-colors hover:bg-canvas has-[[data-checked]]:border-brand has-[[data-checked]]:bg-brand-soft">
              <Radio
                value={option.value}
                class="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-line bg-surface data-[checked]:border-brand"
              >
                <RadioIndicator class="size-2 rounded-full bg-brand" />
              </Radio>
              <span class="flex flex-col">
                <span class="text-sm font-medium">{option.label}</span>
                <span class="text-xs text-muted">{option.description}</span>
              </span>
            </label>
          )}
        </For>
      </RadioGroup>
    </Card>
  );
}
