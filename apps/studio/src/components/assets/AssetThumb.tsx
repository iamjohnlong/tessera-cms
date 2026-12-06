import type { FunctionReturnType } from "convex/server";
import { Show } from "solid-js";
import type { api } from "~/lib/convex";

export type AssetView = NonNullable<FunctionReturnType<typeof api.assets.get>>;

/** 1.4 MB, 820 KB, 12 B. */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/** The file's extension in capitals, for files without a picture. */
const extensionOf = (fileName: string) =>
  (/\.([a-z0-9]{1,5})$/i.exec(fileName)?.[1] ?? "FILE").toUpperCase();

/**
 * A square preview: images are drawn over their blurred preview and dominant color while they
 * load; other files show their extension. Decorative: callers label it.
 */
export function AssetThumb(props: { asset: AssetView; class?: string }) {
  return (
    <span
      aria-hidden="true"
      class={`relative flex items-center justify-center overflow-hidden bg-slate-100 dark:bg-slate-800 ${props.class ?? "size-16 rounded-md"}`}
      style={{
        "background-color": props.asset.dominantColor,
        "background-image": props.asset.lqip ? `url("${props.asset.lqip}")` : undefined,
        "background-size": "cover",
        "background-position": "center",
      }}
    >
      <Show
        when={props.asset.kind === "image" && props.asset.url}
        fallback={
          <span class="text-xs font-semibold text-slate-500">
            {extensionOf(props.asset.fileName)}
          </span>
        }
      >
        {(url) => (
          <img src={url()} alt="" loading="lazy" decoding="async" class="size-full object-cover" />
        )}
      </Show>
    </span>
  );
}
