import type { Block } from "~/lib/queries";
import { sourceAttributes } from "~/lib/site";
import type { CallToActionFieldsFragment } from "~/lib/tessera.gen";

const CTA_CLASSES: Record<string, string> = {
  Primary: "bg-indigo-600 text-white hover:bg-indigo-500",
  Secondary: "border border-slate-300 bg-white text-slate-900 hover:bg-slate-50",
  Link: "text-indigo-600 underline",
};

export function CtaLink(props: { cta: CallToActionFieldsFragment }) {
  return (
    <a
      href={props.cta.url ?? undefined}
      className={`inline-flex rounded-md px-4 py-2 text-sm font-medium ${CTA_CLASSES[props.cta.style ?? "Primary"]}`}
    >
      {props.cta.label}
    </a>
  );
}

/**
 * A page's modular content: one section per block, by component type. In preview mode each
 * block is marked (`data-tessera-block`), so the visual editing overlay can add, move and remove
 * blocks from the page.
 */
export function Blocks(props: {
  blocks: Block[] | null;
  page: { id: string; model: string };
  preview: boolean;
}) {
  const { preview } = props;
  return (
    <div {...sourceAttributes(preview, { entry: props.page.id, model: props.page.model })}>
      {props.blocks?.map((block, index) => {
        const path = `blocks[${index}]`;
        const mark = sourceAttributes(preview, { block: path, blockType: block.__typename });
        switch (block.__typename) {
          case "Hero":
            return (
              <section
                key={path}
                {...mark}
                className="px-6 py-24 text-white"
                style={{ backgroundColor: block.backgroundColor?.css ?? "#1e293b" }}
              >
                <div className="mx-auto max-w-4xl">
                  <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">{block.heading}</h1>
                  {block.subheading && (
                    <p className="mt-4 max-w-2xl text-lg text-slate-200">{block.subheading}</p>
                  )}
                  {block.cta && (
                    <div className="mt-8">
                      <CtaLink cta={block.cta} />
                    </div>
                  )}
                </div>
              </section>
            );
          case "Quote":
            return (
              <figure key={path} {...mark} className="mx-auto max-w-3xl px-6 py-16 text-center">
                <blockquote className="text-2xl font-medium text-slate-900">
                  “{block.text}”
                </blockquote>
                {block.attribution && (
                  <figcaption className="mt-4 text-slate-500">— {block.attribution}</figcaption>
                )}
              </figure>
            );
          case "Gallery":
            return (
              <section key={path} {...mark} className="mx-auto max-w-5xl px-6 py-12">
                <div
                  {...sourceAttributes(preview, { field: `${path}.imageUrls` })}
                  className="grid grid-cols-1 gap-4 sm:grid-cols-3"
                >
                  {block.imageUrls?.map((url) => (
                    <div
                      key={url}
                      className="flex aspect-video items-center justify-center rounded-lg bg-slate-100 p-3 text-center text-xs break-all text-slate-500"
                    >
                      {url}
                    </div>
                  ))}
                </div>
                {block.caption && (
                  <p className="mt-3 text-center text-sm text-slate-500">{block.caption}</p>
                )}
              </section>
            );
          case "CallToAction":
            return (
              <section key={path} {...mark} className="mx-auto max-w-3xl px-6 py-12 text-center">
                <CtaLink cta={block} />
              </section>
            );
          default:
            return null;
        }
      })}
    </div>
  );
}
