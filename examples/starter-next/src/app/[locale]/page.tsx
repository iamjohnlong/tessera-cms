import Link from "next/link";
import { notFound } from "next/navigation";
import { Blocks } from "~/components/Blocks";
import { Live } from "~/components/Live";
import { PostCard } from "~/components/PostCard";
import { HOME } from "~/lib/queries";
import { localeOf } from "~/lib/site";
import { localeChain, previewToken, read } from "~/lib/tessera";

export default async function HomePage(props: PageProps<"/[locale]">) {
  const locale = localeOf((await props.params).locale);
  if (!locale) notFound();
  const variables = { locales: localeChain(locale) };
  const token = await previewToken();
  const preview = token !== null;
  const home = await read(HOME, variables);
  const featured = home.page?.featured ?? [];
  return (
    <>
      <Live query={String(HOME)} variables={variables} token={token} />
      {home.page ? (
        <Blocks
          blocks={home.page.blocks}
          page={{ id: home.page.id, model: "Page" }}
          preview={preview}
        />
      ) : (
        <p className="px-6 py-24 text-center text-slate-500">Publish a page with slug "home".</p>
      )}
      <section className="mx-auto max-w-5xl px-6 py-12">
        <div className="mb-6 flex items-baseline justify-between">
          <h2 className="text-2xl font-semibold">Latest posts</h2>
          <Link href={`/${locale}/blog`} className="text-sm text-indigo-600">
            All posts →
          </Link>
        </div>
        <div className="grid gap-6 sm:grid-cols-3">
          {home.posts.map((post) => (
            <PostCard key={post.id} post={post} locale={locale} preview={preview} />
          ))}
        </div>
      </section>
      {featured.length > 0 && (
        <section className="mx-auto max-w-5xl px-6 py-12">
          <h2 className="mb-4 text-2xl font-semibold">Featured</h2>
          <ul className="flex flex-wrap gap-3">
            {featured.map((item) => (
              <li
                key={`${item.__typename}:${item.slug}`}
                className="rounded-full border border-slate-200 px-4 py-2 text-sm"
              >
                {item.__typename === "Author" ? (
                  <span>Author: {item.name}</span>
                ) : item.slug ? (
                  <Link href={`/${locale}/blog/${item.slug}`} className="hover:underline">
                    {item.title}
                  </Link>
                ) : (
                  <span>{item.title}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
