import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Badge, Button, Card, RelativeTime, SwitchField } from "@tessera/ui";
import { toast } from "@ui-sdk/solid/toast";
import { For, Loading, Show } from "solid-js";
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
      title="Assets"
      description="Where uploaded files are kept, how large they can be, and what's kept of photos' metadata."
      actions={
        <Show when={!canWrite()}>
          <ViewOnlyBadge permission="settings:write" />
        </Show>
      }
    >
      <Loading fallback={<RowsSkeleton rows={4} />}>
        <Card
          title="Storage"
          description="Chosen for the whole install with environment variables (docs/SELF-HOSTING.md)."
          flush
        >
          <dl class="m-0 divide-y divide-line">
            <DetailRow label="Files are kept in">
              <Show when={settings.data.storage === "r2"} fallback={<span>Convex storage</span>}>
                <span>Cloudflare R2</span>
                <Show when={settings.data.bucket}>{(bucket) => <Mono>{bucket()}</Mono>}</Show>
              </Show>
              <Show when={settings.data.r2Missing}>
                <Badge tone="warning">R2 chosen but not configured</Badge>
              </Show>
            </DetailRow>
            <Show when={settings.data.publicUrl}>
              {(url) => (
                <DetailRow label="Public URL">
                  <Mono>{url()}</Mono>
                </DetailRow>
              )}
            </Show>
            <DetailRow label="Largest file">{sizeText(settings.data.maxBytes)}</DetailRow>
            <Show when={settings.data.multipartThresholdBytes}>
              {(threshold) => (
                <DetailRow label="Uploaded in parts">
                  Files over {sizeText(threshold())}, resumable
                </DetailRow>
              )}
            </Show>
            <DetailRow label="Image transforms">
              Originals up to{" "}
              {settings.data.transformMaxMegapixels > 0
                ? `${settings.data.transformMaxMegapixels} megapixels`
                : "any size"}
              {settings.data.transformMaxBytes > 0
                ? ` and ${sizeText(settings.data.transformMaxBytes)}`
                : ""}
              ; larger ones are{" "}
              {settings.data.oversizeTransforms === "refuse" ? "refused" : "served as they are"}
            </DetailRow>
          </dl>
        </Card>
        <Card title="Photos">
          <SwitchField
            label="Keep the location of photos"
            description="Off: the place a photo was taken (GPS in its EXIF and XMP) is removed from the file when it's uploaded. Camera, lens and time are kept."
            checked={settings.data.keepLocation}
            disabled={!canWrite()}
            onCheckedChange={async (keepLocation) => {
              try {
                await setKeepLocation({ projectId: workspace().project._id, keepLocation });
                toast(keepLocation ? "Locations are kept" : "Locations are removed on upload");
              } catch (error) {
                toast("Couldn't save", { description: toAppError(error).message });
              }
            }}
          />
        </Card>
        <Show when={settings.data.canMigrate}>
          <Card
            title="Move files"
            description="Copies every asset file of the install into the other storage, in batches; links keep working. Also available as `npx convex run assetMigration:start`."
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
                      toast("Moving files");
                    } catch (error) {
                      toast("Couldn't start", { description: toAppError(error).message });
                    }
                  }}
                >
                  Move all to {settings.data.storage === "r2" ? "R2" : "Convex storage"}
                </Button>
              </Show>
            }
            flush
          >
            <Show
              when={settings.data.migrations.length > 0}
              fallback={<p class="m-0 px-5 py-4 text-[0.8125rem] text-muted">No moves yet.</p>}
            >
              <ul class="m-0 list-none divide-y divide-line p-0">
                <For each={settings.data.migrations}>
                  {(run) => (
                    <li class="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-[0.8125rem]">
                      <Badge tone={MIGRATION_TONES[run.status]}>{run.status}</Badge>
                      <span>To {run.to === "r2" ? "R2" : "Convex storage"}</span>
                      <span class="text-muted">
                        {run.moved} moved · {run.skipped} already there · {run.failed} failed
                      </span>
                      <span class="ml-auto text-xs text-muted">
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
