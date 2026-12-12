import { Icon } from "@tessera-cms/ui";
import { For, Show } from "solid-js";
import { locale, t } from "~/i18n";
import type { AssetView } from "./AssetThumb";

/** `0.004` as `1/250 s`, `2` as `2 s`. */
const exposureText = (seconds: number) =>
  seconds >= 1 ? `${seconds} s` : `1/${Math.round(1 / seconds)} s`;

/**
 * When a photo was taken, as the camera's clock showed it, with the camera's UTC offset when it
 * recorded one: `May 1, 2026, 1:45 PM (UTC+02:00)`.
 */
function takenText(takenAt: string): string {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})([+-]\d{2}:\d{2})?$/.exec(takenAt);
  if (!match) return takenAt;
  const text = new Date(`${match[1]}Z`).toLocaleString(locale(), {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  return match[2] ? `${text} (UTC${match[2]})` : text;
}

/**
 * The photo metadata of an asset (AST-02, docs/ASSETS.md): camera, lens, exposure, when and
 * where it was taken, or that the location was removed on upload. Also says when image
 * transforms serve the original as it is, because it's over the size limit (AST-03).
 */
export function PhotoMetadata(props: { asset: AssetView }) {
  const rows = () => {
    const exif = props.asset.exif;
    if (!exif) return [];
    const camera =
      exif.make && exif.model && !exif.model.startsWith(exif.make)
        ? `${exif.make} ${exif.model}`
        : (exif.model ?? exif.make);
    const exposure = [
      exif.exposureTime !== undefined ? exposureText(exif.exposureTime) : null,
      exif.fNumber !== undefined ? `f/${exif.fNumber}` : null,
      exif.iso !== undefined ? `ISO ${exif.iso}` : null,
      exif.focalLength !== undefined
        ? t("photoMetadata.mm", { focalLength: exif.focalLength })
        : null,
    ]
      .filter((part) => part !== null)
      .join(" · ");
    return [
      [t("photoMetadata.camera"), camera],
      [t("photoMetadata.lens"), exif.lens],
      [t("photoMetadata.exposure"), exposure || undefined],
      [t("photoMetadata.taken"), exif.takenAt ? takenText(exif.takenAt) : undefined],
    ].filter((row): row is [string, string] => row[1] !== undefined);
  };

  return (
    <Show when={props.asset.exif || props.asset.transformLimit || props.asset.locationCheck}>
      <section aria-label={t("photoMetadata.photoDetails")} class="flex flex-col gap-2.5">
        {/* Images aren't served until the server has removed their location (AST-02). */}
        <Show when={props.asset.locationCheck}>
          {(check) => (
            <p
              role={check() === "failed" ? "alert" : "status"}
              class={`m-0 flex items-start gap-1.5 rounded-lg border px-3 py-2 text-xs ${
                check() === "failed"
                  ? "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                  : "border-line bg-canvas text-muted"
              }`}
            >
              <Icon name="mapPin" class="mt-px size-3.5 shrink-0" />
              <span>
                {check() === "failed"
                  ? (props.asset.locationCheckError ?? t("photoMetadata.theLocationCheckFailed"))
                  : t("photoMetadata.checkingThePhotoForALocation")}
              </span>
            </p>
          )}
        </Show>
        <Show when={props.asset.exif}>
          {(exif) => (
            <>
              <h3 class="m-0 text-[0.8125rem] font-semibold">{t("photoMetadata.photo")}</h3>
              <dl class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[0.8125rem]">
                <For each={rows()}>
                  {([term, value]) => (
                    <>
                      <dt class="text-muted">{term}</dt>
                      <dd class="m-0 min-w-0 truncate font-medium" title={value}>
                        {value}
                      </dd>
                    </>
                  )}
                </For>
                <dt class="text-muted">{t("photoMetadata.location")}</dt>
                <dd class="m-0 min-w-0">
                  <Show
                    when={exif().gps}
                    fallback={
                      <span class="text-muted">
                        {exif().gpsRemoved
                          ? t("photoMetadata.removedOnUpload")
                          : exif().gpsInFile
                            ? t("photoMetadata.inTheFileItCouldntBe")
                            : t("common.none")}
                      </span>
                    }
                  >
                    {(gps) => (
                      <a
                        class="link inline-flex items-center gap-1 font-medium"
                        href={`https://www.openstreetmap.org/?mlat=${gps().lat}&mlon=${gps().lng}#map=15/${gps().lat}/${gps().lng}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Icon name="mapPin" class="size-3.5" />
                        {gps().lat.toFixed(5)}, {gps().lng.toFixed(5)}
                        <Show when={gps().altitude !== undefined}>
                          <span class="font-normal text-muted"> · {gps().altitude} m</span>
                        </Show>
                      </a>
                    )}
                  </Show>
                </dd>
              </dl>
            </>
          )}
        </Show>
        <Show when={props.asset.transformLimit}>
          {(limit) => (
            <p class="m-0 flex items-start gap-1.5 text-xs text-muted">
              <Icon name="image" class="mt-px size-3.5 shrink-0" />
              <span>
                {t("photoMetadata.resizedVersionsServeTheOriginalAs", { limit: limit() })}
              </span>
            </p>
          )}
        </Show>
      </section>
    </Show>
  );
}
