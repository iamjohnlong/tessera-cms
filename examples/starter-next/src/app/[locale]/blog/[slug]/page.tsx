import type { ResultOf } from "@tessera-cms/client";
import { type ComponentProps, type EntryProps, RichText } from "@tessera-cms/client/react";
import { clean } from "@tessera-cms/visual-editing/stega";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CoverImage } from "~/components/CoverImage";
import { Live } from "~/components/Live";
import { POST } from "~/lib/queries";
import { formatDate, localeOf, sourceAttributes } from "~/lib/site";
import { localeChain, previewToken, read } from "~/lib/tessera";

type Props = PageProps<"/[locale]/blog/[slug]">;

/** The post body as the query selects it: its embeds type the renderers below. */
type Body = NonNullable<NonNullable<ResultOf<typeof POST>["post"]>["body"]>;

/** An entry embedded in the text (an Author). */
function EntryEmbed({ entry }: EntryProps<NonNullable<Body["references"]>[number]>) {
  return (
    <aside className="my-6 rounded-xl border border-slate-200 p-4">
      <strong>{entry.name}</strong>
      {entry.bio && <p className="mt-1 text-sm text-slate-600">{entry.bio}</p>}
    </aside>
  );
}

/** A Callout component embedded in the text, as a block or inside a line. */
function Callout({ item, inline }: ComponentProps<NonNullable<Body["components"]>[number]>) {
  return inline ? (
    <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-sm font-medium text-indigo-800">
      {item.title}
    </span>
  ) : (
    <aside className="my-6 rounded-xl border-l-4 border-indigo-500 bg-indigo-50 px-5 py-4">
      <p className="m-0 font-semibold text-indigo-900">{item.title}</p>
      {item.body && <p className="m-0 mt-1 text-sm text-indigo-800">{item.body}</p>}
    </aside>
  );
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { locale, slug } = await props.params;
  const chain = localeChain(localeOf(locale) ?? "en");
  // The same read as the page's: one cached copy serves both. Meta tags get the plain text.
  const post = clean((await read(POST, { slug, locales: chain })).post);
  return {
    title: post?.seo?.metaTitle ?? post?.title ?? "Post",
    description: post?.seo?.metaDescription ?? post?.excerpt ?? "",
  };
}

export default async function PostPage(props: Props) {
  const params = await props.params;
  const locale = localeOf(params.locale);
  if (!locale) notFound();
  const variables = { slug: params.slug, locales: localeChain(locale) };
  const token = await previewToken();
  const preview = token !== null;
  const { post } = await read(POST, variables);
  if (!post) notFound();
  return (
    <article
      {...sourceAttributes(preview, { entry: post.id, model: "Post" })}
      className="mx-auto max-w-3xl px-6 py-12"
    >
      <Live query={String(POST)} variables={variables} token={token} />
      <Link href={`/${locale}/blog`} className="text-sm text-indigo-600">
        ← Blog
      </Link>
      <div className="mt-6 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        {post.category && (
          <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">
            {post.category}
          </span>
        )}
        {post.difficulty && (
          <span className="rounded-full bg-slate-100 px-2 py-0.5">{post.difficulty}</span>
        )}
        {post.publishedOn && <span>{formatDate(post.publishedOn, locale)}</span>}
        {post.readingMinutes ? <span>· {post.readingMinutes} min read</span> : null}
        {post.rating !== null && <span>· ★ {post.rating.toFixed(1)}</span>}
      </div>
      <h1 className="mt-3 text-4xl font-bold tracking-tight">{post.title}</h1>
      {post.coverImage && (
        <CoverImage
          image={post.coverImage}
          eager
          className="mt-6 aspect-[40/21] rounded-xl"
          attrs={sourceAttributes(preview, { field: "coverImage" })}
        />
      )}
      {post.excerpt && <p className="mt-4 text-lg text-slate-600">{post.excerpt}</p>}
      {locale !== "en" && !post.localizations.includes(locale) && (
        <p className="mt-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Not translated yet: showing the English version.
        </p>
      )}
      {/* Rich text with its embeds (docs/RICH-TEXT.md): assets render as figures, Author
          entries and Callout components with the components below. */}
      <RichText
        className="prose-body mt-8"
        content={post.body}
        renderers={{ entry: EntryEmbed, components: { Callout } }}
      />
      <div className="mt-8 flex flex-wrap gap-2 text-xs">
        {post.platforms?.map((platform) => (
          <span key={platform} className="rounded bg-slate-100 px-2 py-1">
            {platform}
          </span>
        ))}
        {post.tags?.map((tag) => (
          <span key={tag} className="text-slate-500">
            #{tag}
          </span>
        ))}
      </div>
      {post.author && (
        <aside className="mt-12 flex items-start gap-4 rounded-xl border border-slate-200 p-5">
          <div
            className="flex size-12 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white"
            style={{ backgroundColor: post.author.avatarColor?.css ?? "#64748b" }}
          >
            {post.author.name?.charAt(0)}
          </div>
          <div>
            <p className="font-semibold">{post.author.name}</p>
            {post.author.bio && (
              <p className="mt-1 text-sm text-slate-600">{post.author.bio.replace(/\*\*/g, "")}</p>
            )}
            {post.author.website && (
              <a href={post.author.website} className="mt-1 inline-block text-sm text-indigo-600">
                {new URL(post.author.website).hostname}
              </a>
            )}
          </div>
        </aside>
      )}
      {post.relatedPosts && post.relatedPosts.length > 0 && (
        <section className="mt-12">
          <h2 className="text-lg font-semibold">Related</h2>
          <ul className="mt-3 list-disc pl-5">
            {post.relatedPosts.map((related) =>
              related.slug ? (
                <li key={related.slug}>
                  <Link
                    href={`/${locale}/blog/${related.slug}`}
                    className="text-indigo-600 hover:underline"
                  >
                    {related.title}
                  </Link>
                </li>
              ) : null,
            )}
          </ul>
        </section>
      )}
    </article>
  );
}
