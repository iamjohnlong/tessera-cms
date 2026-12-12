import { clean } from "@tessera-cms/visual-editing/stega";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Blocks } from "~/components/Blocks";
import { Live } from "~/components/Live";
import { PAGE } from "~/lib/queries";
import { localeOf } from "~/lib/site";
import { localeChain, previewToken, read } from "~/lib/tessera";

type Props = PageProps<"/[locale]/[slug]">;

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { locale, slug } = await props.params;
  const { page } = await read(PAGE, { slug, locales: localeChain(localeOf(locale) ?? "en") });
  return { title: clean(page?.title) ?? "Page" };
}

/** Any published Page by slug, rendered from its blocks. */
export default async function ContentPage(props: Props) {
  const params = await props.params;
  const locale = localeOf(params.locale);
  if (!locale) notFound();
  const variables = { slug: params.slug, locales: localeChain(locale) };
  const token = await previewToken();
  const { page } = await read(PAGE, variables);
  if (!page) notFound();
  return (
    <>
      <Live query={String(PAGE)} variables={variables} token={token} />
      <h1 className="mx-auto max-w-3xl px-6 pt-12 text-4xl font-bold">{page.title}</h1>
      <Blocks blocks={page.blocks} page={{ id: page.id, model: "Page" }} preview={token !== null} />
    </>
  );
}
