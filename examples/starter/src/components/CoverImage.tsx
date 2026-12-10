import type { ImageFragment } from "~/lib/tessera.gen";

/**
 * An asset image at a fixed aspect ratio, cropped to fill it. Its blurred preview and dominant
 * color show until the file loads. `attrs` are extra attributes, e.g. its source in preview mode.
 */
export function CoverImage(props: {
  image: ImageFragment & { url: string };
  class?: string;
  eager?: boolean;
  attrs?: Record<string, string>;
}) {
  return (
    <img
      {...props.attrs}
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
