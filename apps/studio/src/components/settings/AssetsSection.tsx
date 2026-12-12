import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Badge, Button, Card, RelativeTime, SwitchField } from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import { For, Loading, Show } from "solid-js";
import { t, tDynamic } from "~/i18n";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { DetailRow, Mono, RowsSkeleton, SettingsSection, ViewOnlyBadge } from "./parts";

const MiB = 1024 * 1024;

/** `5368709120` as `5 GB`, `67108864` as `64 MB`. */
const sizeText = (bytes: number) =>
  bytes >= 1024 * MiB
    ? `${Math.round((bytes / 1024 / MiB) * 10) / 10} GB`
    : `${Math.round(bytes / MiB)} MB`;

const MIGRATION_TONES = {
  running: "info",
  done: "success",
  stopped: "warning",
  failed: "danger",
} as const;

/**
 * Settings → Assets (AST-01/02/03, docs/ASSETS.md): where the deployment keeps asset files and
 * its upload and transform limits (set with environment variables, so shown, not edited), the
 * project's photo location setting, and, for instance owners and admins, moving files between
 * Convex storage and R2.
 */
export function AssetsSection() {
  const workspace = useWorkspace();
  const settings = useQuery(() =>
    convexQuery(api.assetSettings.get, { projectId: workspace().project._id }),
  );
  const setKeepLocation = useConvexMutation(api.assetSettings.setKeepLocation);
  const migrate = useConvexMutation(api.assetSettings.migrate);
  const canWrite = () => workspace().permissions.includes("settings:write");

  return (
    <SettingsSection
      id="assets"
      title={t("common.assets")}
      description={t("assetsSection.whereUploadedFilesAreKeptHow")}
      actions={
        <Show when={!canWrite()}>
          <ViewOnlyBadge permission="settings:write" />
        </Show>
      }
    >
      <Loading fallback={<RowsSkeleton rows={4} />}>
        <Card
          title={t("assetsSection.storage")}
          description={t("assetsSection.chosenForTheWholeInstallWith")}
          flush
        >
          <dl class="m-0 divide-y divide-line">
            <DetailRow label={t("assetsSection.filesAreKeptIn")}>
              <Show
                when={settings.data.storage === "r2"}
                fallback={<span>{t("assetsSection.convexStorage")}</span>}
              >
                <span>{t("assetsSection.cloudflareR2")}</span>
                <Show when={settings.data.bucket}>{(bucket) => <Mono>{bucket()}</Mono>}</Show>
              </Show>
              <Show when={settings.data.r2Missing}>
                <Badge tone="warning">{t("assetsSection.r2ChosenButNotConfigured")}</Badge>
              </Show>
            </DetailRow>
            <Show when={settings.data.publicUrl}>
              {(url) => (
                <DetailRow label={t("assetsSection.publicUrl")}>
                  <Mono>{url()}</Mono>
                </DetailRow>
              )}
            </Show>
            <DetailRow label={t("assetsSection.largestFile")}>
              {sizeText(settings.data.maxBytes)}
            </DetailRow>
            <Show when={settings.data.multipartThresholdBytes}>
              {(threshold) => (
                <DetailRow label={t("assetsSection.uploadedInParts")}>
                  {t("assetsSection.filesOverResumable", { sizeText: sizeText(threshold()) })}
                </DetailRow>
              )}
            </Show>
            <DetailRow label={t("assetsSection.imageTransforms")}>
              {t("assetsSection.originalsUpToLargerOnesAre", {
                value:
                  settings.data.transformMaxMegapixels > 0
                    ? t("assetsSection.megapixels", {
                        transformMaxMegapixels: settings.data.transformMaxMegapixels,
                      })
                    : t("assetsSection.anySize"),
                value2:
                  settings.data.transformMaxBytes > 0
                    ? t("assetsSection.and", {
                        sizeText: sizeText(settings.data.transformMaxBytes),
                      })
                    : "",
                value3:
                  settings.data.oversizeTransforms === "refuse"
                    ? t("assetsSection.refused")
                    : t("assetsSection.servedAsTheyAre"),
              })}
            </DetailRow>
          </dl>
        </Card>
        <Card title={t("assetsSection.photos")}>
          <SwitchField
            label={t("assetsSection.keepTheLocationOfPhotos")}
            description={t("assetsSection.offThePlaceAPhotoWas")}
            checked={settings.data.keepLocation}
            disabled={!canWrite()}
            onCheckedChange={async (keepLocation) => {
              try {
                await setKeepLocation({ projectId: workspace().project._id, keepLocation });
                toast(
                  keepLocation
                    ? t("assetsSection.locationsAreKept")
                    : t("assetsSection.locationsAreRemovedOnUpload"),
                );
              } catch (error) {
                toast(t("assetsSection.couldntSave"), { description: toAppError(error).message });
              }
            }}
          />
        </Card>
        <Show when={settings.data.canMigrate}>
          <Card
            title={t("assetsSection.moveFiles")}
            description={t("assetsSection.copiesEveryAssetFileOfThe")}
            actions={
              <Show when={settings.data.storage === "r2" || settings.data.bucket}>
                <Button
                  size="sm"
                  disabled={settings.data.migrations.some((run) => run.status === "running")}
                  onClick={async () => {
                    try {
                      await migrate({
                        projectId: workspace().project._id,
                        to: settings.data.storage,
                      });
                      toast(t("assetsSection.movingFiles"));
                    } catch (error) {
                      toast(t("assetsSection.couldntStart"), {
                        description: toAppError(error).message,
                      });
                    }
                  }}
                >
                  {t("assetsSection.moveAllTo", {
                    value: settings.data.storage === "r2" ? "R2" : t("assetsSection.convexStorage"),
                  })}
                </Button>
              </Show>
            }
            flush
          >
            <Show
              when={settings.data.migrations.length > 0}
              fallback={
                <p class="m-0 px-5 py-4 text-[0.8125rem] text-muted">
                  {t("assetsSection.noMovesYet")}
                </p>
              }
            >
              <ul class="m-0 list-none divide-y divide-line p-0">
                <For each={settings.data.migrations}>
                  {(run) => (
                    <li class="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-[0.8125rem]">
                      <Badge tone={MIGRATION_TONES[run.status]}>
                        {tDynamic("assetsSection.status.", run.status, run.status)}
                      </Badge>
                      <span>
                        {t("assetsSection.to", {
                          value: run.to === "r2" ? "R2" : t("assetsSection.convexStorage"),
                        })}
                      </span>
                      <span class="text-muted">
                        {t("assetsSection.movedAlreadyThereFailed", {
                          moved: run.moved,
                          skipped: run.skipped,
                          failed: run.failed,
                        })}
                      </span>
                      <span class="ms-auto text-xs text-muted">
                        <RelativeTime time={run.updatedAt} />
                      </span>
                      <Show when={run.errors.at(-1)}>
                        {(error) => (
                          <p class="m-0 w-full truncate text-xs text-muted" title={error().message}>
                            {error().message}
                          </p>
                        )}
                      </Show>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Card>
        </Show>
      </Loading>
    </SettingsSection>
  );
}
