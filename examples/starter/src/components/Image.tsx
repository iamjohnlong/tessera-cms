import type { AssetProps, RichTextAssetData } from "@tessera-cms/client/solid";
import { Show } from "solid-js";
import { type ImageSource, imageUrls, objectPosition, type VercelImages } from "~/lib/image";

/**
 * The image hosts Vercel Image Optimization may fetch from, comma-separated: `vite.config.ts`
 * defines it on Vercel builds only, from the deployment's URLs. Empty elsewhere.
 */
const hosts = import.meta.env.VERCEL_IMAGE_HOSTS as string;
const vercel: VercelImages | null = hosts ? { hosts: hosts.split(",") } : null;

/** An asset image as the queries select it (`...Image`, plus `srcSet` where it's resized). */
export interface ImageData extends ImageSource {
  alt?: string | null;
  width?: number | null;
  height?: number | null;
  lqip?: string | null;
  dominantColor?: string | null;
  focalPoint?: { x: number; y: number } | null;
}

/**
 * Every image the site renders. On Vercel it's resized and converted by Vercel Image
 * Optimization at the configured sizes; elsewhere it uses Tessera's imgproxy `srcSet`, or the
 * original (SVGs and other non-raster files always are). Its size is set, so nothing moves when
 * it loads, its blurred preview and dominant color show until then, and crops keep the focal
 * point in view. `sizes` says how wide it's shown; `eager` is for images above the fold. `attrs`
 * are extra attributes, e.g. its source in preview mode.
 */
export function Image(props: {
  image: ImageData;
  sizes: string;
  /** Alt text for this use, else the asset's. */
  alt?: string;
  class?: string;
  eager?: boolean;
  attrs?: Record<string, string>;
}) {
  const urls = () => imageUrls(props.image, vercel);
  const sized = () => Boolean(props.image.width && props.image.height);
  return (
    <img
      {...props.attrs}
      src={urls().src}
      srcset={urls().srcset}
      sizes={urls().srcset ? props.sizes : undefined}
      alt={props.alt ?? props.image.alt ?? ""}
      width={sized() ? (props.image.width ?? undefined) : undefined}
      height={sized() ? (props.image.height ?? undefined) : undefined}
      loading={props.eager ? "eager" : "lazy"}
      fetchpriority={props.eager ? "high" : undefined}
      decoding="async"
      class={props.class}
      style={{
        "object-position": objectPosition(props.image.focalPoint),
        "background-color": props.image.dominantColor ?? undefined,
        "background-image": props.image.lqip ? `url("${props.image.lqip}")` : undefined,
        "background-size": "cover",
      }}
    />
  );
}

/**
 * An asset embedded in rich text (the `RichText` `asset` renderer): images through `Image`, at
 * the article column's width, with their caption; other files as a link to the file.
 */
export function AssetFigure(props: AssetProps<RichTextAssetData>) {
  const image = () =>
    props.asset.mimeType ? props.asset.mimeType.startsWith("image/") : props.asset.width != null;
  return (
    <figure data-asset-id={props.asset.id}>
      <Show
        when={image()}
        fallback={
          <a href={props.asset.url}>{props.caption ?? props.asset.fileName ?? props.asset.url}</a>
        }
      >
        <Image image={props.asset} alt={props.alt} sizes="(min-width: 48rem) 48rem, 100vw" />
        <Show when={props.caption}>
          <figcaption>{props.caption}</figcaption>
        </Show>
      </Show>
    </figure>
  );
}
