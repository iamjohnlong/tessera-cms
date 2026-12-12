import type { JSX } from "@solidjs/web";
import type { AssetKind } from "@tessera-cms/core";
import type { FunctionReturnType } from "convex/server";
import { Show } from "solid-js";
import { t } from "~/i18n";
import type { api } from "~/lib/convex";

export type AssetView = NonNullable<FunctionReturnType<typeof api.assets.get>>;

/** 1.4 MB, 820 KB, 12 B. */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/** The file's extension in capitals, for files without a picture. */
export const extensionOf = (fileName: string) =>
  (/\.([a-z0-9]{1,5})$/i.exec(fileName)?.[1] ?? "FILE").toUpperCase();

/** Per kind: its name, a tinted tile for files without a picture, and an icon (Lucide paths). */
export const ASSET_KIND_INFO: Record<
  AssetKind,
  { label: string; tile: string; icon: () => JSX.Element }
> = {
  image: {
    get label() {
      return t("assetThumb.image");
    },
    tile: "bg-indigo-50 text-indigo-500 dark:bg-indigo-500/10 dark:text-indigo-300",
    icon: () => (
      <>
        <rect width="18" height="18" x="3" y="3" rx="2" />
        <circle cx="9" cy="9" r="2" />
        <path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21" />
      </>
    ),
  },
  video: {
    get label() {
      return t("assetThumb.video");
    },
    tile: "bg-violet-50 text-violet-500 dark:bg-violet-500/10 dark:text-violet-300",
    icon: () => (
      <>
        <rect width="18" height="18" x="3" y="3" rx="2" />
        <path d="M7 3v18M3 7.5h4M3 12h18M3 16.5h4M17 3v18M17 7.5h4M17 16.5h4" />
      </>
    ),
  },
  audio: {
    get label() {
      return t("common.audio");
    },
    tile: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300",
    icon: () => (
      <>
        <path d="M9 18V5l12-2v13" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
      </>
    ),
  },
  document: {
    get label() {
      return t("assetThumb.document");
    },
    tile: "bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-300",
    icon: () => (
      <>
        <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
        <path d="M14 2v4a2 2 0 0 0 2 2h4M10 9H8M16 13H8M16 17H8" />
      </>
    ),
  },
  other: {
    get label() {
      return t("assetThumb.file");
    },
    tile: "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
    icon: () => (
      <>
        <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
        <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      </>
    ),
  },
};

/** A kind's icon, sized by its class. Decorative. */
export function AssetKindIcon(props: { kind: AssetKind; class?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      class={props.class ?? "size-4"}
    >
      {ASSET_KIND_INFO[props.kind].icon()}
    </svg>
  );
}

/**
 * A preview: images are drawn over their blurred preview and dominant color while they load;
 * other files show their kind's icon on a tint, with the extension when there's room.
 * Decorative: callers label it.
 */
export function AssetThumb(props: { asset: AssetView; class?: string }) {
  return (
    <Show
      when={props.asset.kind === "image" && props.asset.url}
      fallback={
        <span
          aria-hidden="true"
          class={`@container flex flex-col items-center justify-center gap-1.5 overflow-hidden ${ASSET_KIND_INFO[props.asset.kind].tile} ${props.class ?? "size-16 rounded-md"}`}
        >
          <AssetKindIcon kind={props.asset.kind} class="size-[min(40%,2.5rem)] min-w-3.5" />
          <span class="hidden text-[10px] font-semibold tracking-wide opacity-80 @min-[5.5rem]:block">
            {extensionOf(props.asset.fileName)}
          </span>
        </span>
      }
    >
      {(url) => (
        <span
          aria-hidden="true"
          class={`relative flex items-center justify-center overflow-hidden bg-zinc-100 dark:bg-zinc-800 ${props.class ?? "size-16 rounded-md"}`}
          style={{
            "background-color": props.asset.dominantColor,
            "background-image": props.asset.lqip ? `url("${props.asset.lqip}")` : undefined,
            "background-size": "cover",
            "background-position": "center",
          }}
        >
          <img
            src={url()}
            alt=""
            loading="lazy"
            decoding="async"
            class="size-full object-cover"
            style={
              props.asset.focalPoint
                ? {
                    "object-position": `${props.asset.focalPoint.x * 100}% ${props.asset.focalPoint.y * 100}%`,
                  }
                : undefined
            }
          />
        </span>
      )}
    </Show>
  );
}
