import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Button, Card, NumberField, SwitchField } from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, Show } from "solid-js";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

/** Days offered when deleting old versions is turned on. */
const DEFAULT_DAYS = 365;

/**
 * Version retention (PUB-03, docs/PUBLISHING.md): how long the environment keeps the versions
 * publishing records. Forever by default; an hourly job deletes versions past the retention.
 */
export function VersionRetentionCard() {
  const workspace = useWorkspace();
  const environmentId = () => workspace().environment._id;
  const retention = useQuery(() =>
    convexQuery(api.versionRetention.get, { environmentId: environmentId() }),
  );
  const save = useConvexMutation(api.versionRetention.set);
  // The unsaved edit; null when there is none.
  const [draft, setDraft] = createSignal<{ days: number | null } | null>(null);
  const [saving, setSaving] = createSignal(false);
  const canEdit = () => workspace().permissions.includes("settings:write");
  const days = () => (draft() ?? retention.data).days;
  const edit = (next: number | null) =>
    setDraft(next === retention.data.days ? null : { days: next });

  const onSave = async () => {
    const next = days();
    setSaving(true);
    try {
      await save({ environmentId: environmentId(), days: next });
      setDraft(null);
      toast(t("versionRetentionCard.versionHistorySaved"), {
        description:
          next === null
            ? t("versionRetentionCard.versionsAreKeptForever")
            : t("versionRetentionCard.versionsAreKeptDays", { next }),
      });
    } catch (error) {
      toast(t("versionRetentionCard.couldntSaveVersionHistory"), {
        description: toAppError(error).message,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      title={t("common.versionHistory")}
      description={t("versionRetentionCard.everyPublishKeepsAVersionOf")}
    >
      <div class="flex flex-col gap-4">
        <SwitchField
          label={t("versionRetentionCard.deleteOldVersions")}
          description={t("versionRetentionCard.checkedHourlyRestoringADeletedVersion")}
          checked={days() !== null}
          disabled={!canEdit()}
          onCheckedChange={(on) => edit(on ? (retention.data.days ?? DEFAULT_DAYS) : null)}
        />
        <div class="flex flex-wrap items-end gap-2">
          <Show when={days() !== null}>
            <div class="max-w-48">
              <NumberField
                label={t("versionRetentionCard.keepVersionsForDays")}
                value={days()}
                disabled={!canEdit()}
                onValueChange={(next) => {
                  if (next !== null) edit(next);
                }}
              />
            </div>
          </Show>
          <Show when={canEdit()}>
            <Button size="sm" disabled={draft() === null || saving()} onClick={() => void onSave()}>
              {t("common.save")}
            </Button>
          </Show>
        </div>
      </div>
    </Card>
  );
}
