import { For, Match, Show, Switch } from "solid-js";
import type { Block } from "~/lib/queries";
import type { CallToActionFieldsFragment } from "~/lib/tessera.gen";
import { useSourceAttributes } from "~/lib/visualEditing";

const CTA_CLASSES: Record<string, string> = {
  Primary: "bg-indigo-600 text-white hover:bg-indigo-500",
  Secondary: "border border-slate-300 bg-white text-slate-900 hover:bg-slate-50",
  Link: "text-indigo-600 underline",
};

export function CtaLink(props: { cta: CallToActionFieldsFragment }) {
  return (
    <a
      href={props.cta.url ?? undefined}
      class={`inline-flex rounded-md px-4 py-2 text-sm font-medium ${CTA_CLASSES[props.cta.style ?? "Primary"]}`}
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
export function Blocks(props: { blocks: Block[] | null; page: { id: string; model: string } }) {
  const source = useSourceAttributes();
  return (
    <div {...source({ entry: props.page.id, model: props.page.model })}>
      <For each={props.blocks}>
        {(block, index) => (
          <Switch>
            <Match when={block.__typename === "Hero" && block}>
              {(hero) => (
                <section
                  {...source({ block: `blocks[${index()}]`, blockType: "Hero" })}
                  class="px-6 py-24 text-white"
                  style={{ "background-color": hero().backgroundColor?.css ?? "#1e293b" }}
                >
                  <div class="mx-auto max-w-4xl">
                    <h1 class="text-4xl font-bold tracking-tight sm:text-5xl">{hero().heading}</h1>
                    <Show when={hero().subheading}>
                      <p class="mt-4 max-w-2xl text-lg text-slate-200">{hero().subheading}</p>
                    </Show>
                    <Show when={hero().cta}>
                      {(cta) => (
                        <div class="mt-8">
                          <CtaLink cta={cta()} />
                        </div>
                      )}
                    </Show>
                  </div>
                </section>
              )}
            </Match>
            <Match when={block.__typename === "Quote" && block}>
              {(quote) => (
                <figure
                  {...source({ block: `blocks[${index()}]`, blockType: "Quote" })}
                  class="mx-auto max-w-3xl px-6 py-16 text-center"
                >
                  <blockquote class="text-2xl font-medium text-slate-900">
                    “{quote().text}”
                  </blockquote>
                  <Show when={quote().attribution}>
                    <figcaption class="mt-4 text-slate-500">— {quote().attribution}</figcaption>
                  </Show>
                </figure>
              )}
            </Match>
            <Match when={block.__typename === "Gallery" && block}>
              {(gallery) => (
                <section
                  {...source({ block: `blocks[${index()}]`, blockType: "Gallery" })}
                  class="mx-auto max-w-5xl px-6 py-12"
                >
                  <div
                    {...source({ field: `blocks[${index()}].imageUrls` })}
                    class="grid grid-cols-1 gap-4 sm:grid-cols-3"
                  >
                    <For each={gallery().imageUrls}>
                      {(url) => (
                        <div class="flex aspect-video items-center justify-center rounded-lg bg-slate-100 p-3 text-center text-xs break-all text-slate-500">
                          {url}
                        </div>
                      )}
                    </For>
                  </div>
                  <Show when={gallery().caption}>
                    <p class="mt-3 text-center text-sm text-slate-500">{gallery().caption}</p>
                  </Show>
                </section>
              )}
            </Match>
            <Match when={block.__typename === "CallToAction" && block}>
              {(cta) => (
                <section
                  {...source({ block: `blocks[${index()}]`, blockType: "CallToAction" })}
                  class="mx-auto max-w-3xl px-6 py-12 text-center"
                >
                  <CtaLink cta={cta()} />
                </section>
              )}
            </Match>
          </Switch>
        )}
      </For>
    </div>
  );
}
