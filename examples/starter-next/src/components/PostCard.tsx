import Link from "next/link";
import { type Locale, sourceAttributes } from "~/lib/site";
import type { PostSummaryFragment } from "~/lib/tessera.gen";
import { CoverImage } from "./CoverImage";

export function PostCard(props: { post: PostSummaryFragment; locale: Locale; preview: boolean }) {
  const { post, preview } = props;
  return (
    <article
      {...sourceAttributes(preview, { entry: post.id, model: "Post" })}
      className="flex flex-col overflow-hidden rounded-xl border border-slate-200"
    >
      {post.coverImage && (
        <CoverImage
          image={post.coverImage}
          className="aspect-[40/21]"
          attrs={sourceAttributes(preview, { field: "coverImage" })}
        />
      )}
      <div className="flex flex-1 flex-col gap-2 p-5">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          {post.category && (
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">
              {post.category}
            </span>
          )}
          {post.readingMinutes ? <span>{post.readingMinutes} min read</span> : null}
        </div>
        <h3 className="text-lg font-semibold">
          {post.slug ? (
            <Link href={`/${props.locale}/blog/${post.slug}`} className="hover:underline">
              {post.title}
            </Link>
          ) : (
            post.title
          )}
        </h3>
        {post.excerpt && <p className="text-sm text-slate-600">{post.excerpt}</p>}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2 text-xs text-slate-500">
          {post.author && <span>by {post.author.name}</span>}
          {post.tags?.map((tag) => (
            <span key={tag}>#{tag}</span>
          ))}
        </div>
      </div>
    </article>
  );
}
