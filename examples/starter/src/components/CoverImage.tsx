import type { Image } from "~/lib/queries";

/**
 * An asset image at a fixed aspect ratio, cropped to fill it. Its blurred preview and dominant
 * color show until the file loads.
 */
export function CoverImage(props: { image: Image; class?: string; eager?: boolean }) {
  return (
    <img
      src={props.image.url}
      alt={props.image.alt ?? ""}
      width={props.image.width ?? undefined}
      height={props.image.height ?? undefined}
      loading={props.eager ? "eager" : "lazy"}
      decoding="async"
      class={`w-full object-cover ${props.class ?? ""}`}
      style={{
        "background-color": props.image.dominantColor ?? undefined,
        "background-image": props.image.lqip ? `url("${props.image.lqip}")` : undefined,
        "background-size": "cover",
      }}
    />
  );
}
