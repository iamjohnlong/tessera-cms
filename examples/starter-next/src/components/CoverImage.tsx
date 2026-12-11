import type { ImageFragment } from "~/lib/tessera.gen";

/**
 * An asset image at a fixed aspect ratio, cropped to fill it. Its blurred preview and dominant
 * color show until the file loads. `attrs` are extra attributes, e.g. its source in preview mode.
 */
export function CoverImage(props: {
  image: ImageFragment & { url: string };
  className?: string;
  eager?: boolean;
  attrs?: Record<string, string>;
}) {
  const { image } = props;
  return (
    // biome-ignore lint/performance/noImgElement: Tessera already resized and converted the file
    <img
      {...props.attrs}
      src={image.url}
      alt={image.alt ?? ""}
      width={image.width ?? undefined}
      height={image.height ?? undefined}
      loading={props.eager ? "eager" : "lazy"}
      decoding="async"
      className={`w-full object-cover ${props.className ?? ""}`}
      style={{
        backgroundColor: image.dominantColor ?? undefined,
        backgroundImage: image.lqip ? `url("${image.lqip}")` : undefined,
        backgroundSize: "cover",
      }}
    />
  );
}
