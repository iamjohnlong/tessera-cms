import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Live } from "~/components/Live";
import { PostCard } from "~/components/PostCard";
import { BLOG } from "~/lib/queries";
import { localeOf } from "~/lib/site";
import { localeChain, previewToken, read } from "~/lib/tessera";
import type { Category } from "~/lib/tessera.gen";

export const metadata: Metadata = { title: "Blog" };

const CATEGORIES = ["News", "Guides", "Releases"] as const satisfies readonly Category[];

const chip = (active: boolean) =>
  `rounded-full px-3 py-1 text-sm ${active ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50"}`;

export default async function BlogPage(props: PageProps<"/[locale]/blog">) {
  const locale = localeOf((await props.params).locale);
  if (!locale) notFound();
  // `?category=Guides` filters the list in the query.
  const search = await props.searchParams;
  const category = CATEGORIES.find((candidate) => candidate === search.category);
  const variables = { locales: localeChain(locale), ...(category ? { where: { category } } : {}) };
  const token = await previewToken();
  const blog = await read(BLOG, variables);
  return (
    <section className="mx-auto max-w-5xl px-6 py-12">
      <Live query={String(BLOG)} variables={variables} token={token} />
      <h1 className="text-3xl font-bold">Blog</h1>
      <nav className="mt-6 flex flex-wrap gap-2" aria-label="Categories">
        <Link href={`/${locale}/blog`} className={chip(!category)}>
          All
        </Link>
        {CATEGORIES.map((candidate) => (
          <Link
            key={candidate}
            href={`/${locale}/blog?category=${candidate}`}
            className={chip(category === candidate)}
          >
            {candidate}
          </Link>
        ))}
      </nav>
      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        {blog.posts.length === 0 && (
          <p className="text-slate-500">No posts in this category yet.</p>
        )}
        {blog.posts.map((post) => (
          <PostCard key={post.id} post={post} locale={locale} preview={token !== null} />
        ))}
      </div>
    </section>
  );
}
