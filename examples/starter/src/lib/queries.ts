/**
 * The site's GraphQL queries and their result types. The types are written by hand here; `tessera
 * typegen` will generate them from the schema.
 */
import type { RichTextNode } from "@tessera/client";

export interface CallToAction {
  label: string;
  url: string;
  style: "Primary" | "Secondary" | "Link" | null;
}

export type Block =
  | {
      __typename: "Hero";
      heading: string;
      subheading: string | null;
      backgroundColor: string | null;
      cta: CallToAction | null;
    }
  | { __typename: "Quote"; text: string; attribution: string | null }
  | { __typename: "Gallery"; imageUrls: string[]; caption: string | null }
  | ({ __typename: "CallToAction" } & CallToAction);

const BLOCKS = `
  blocks {
    __typename
    ... on Hero { heading subheading backgroundColor cta { label url style } }
    ... on Quote { text attribution }
    ... on Gallery { imageUrls caption }
    ... on CallToAction { label url style }
  }`;

export interface LayoutData {
  siteSettings: {
    siteName: string;
    tagline: string | null;
    primaryColor: string | null;
    socialLinks: string[];
    footerCta: CallToAction | null;
  } | null;
  pages: { title: string; slug: string }[];
}

export const LAYOUT = `query Layout($locales: [Locale!]) {
  siteSettings(locales: $locales) {
    siteName tagline primaryColor socialLinks
    footerCta { label url style }
  }
  pages(where: { showInNavigation: true }, orderBy: navigationOrder_ASC, locales: $locales) {
    title slug
  }
}`;

/** An image asset, its URL already resized and converted (when the deployment runs imgproxy). */
export interface Image {
  url: string;
  alt: string | null;
  width: number | null;
  height: number | null;
  lqip: string | null;
  dominantColor: string | null;
}

const IMAGE = (transform: string) =>
  `{ url(transform: { ${transform} }) alt width height lqip dominantColor }`;

export interface PostSummary {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  publishedOn: string | null;
  category: string | null;
  readingMinutes: number | null;
  tags: string[];
  author: { name: string } | null;
  coverImage: Image | null;
}

const POST_SUMMARY = `id title slug excerpt publishedOn category readingMinutes tags author { name }
  coverImage ${IMAGE("width: 640, height: 336, format: WEBP")}`;

export interface HomeData {
  page: {
    id: string;
    title: string;
    blocks: Block[];
    featured: (
      | { __typename: "Post"; title: string; slug: string; excerpt: string | null }
      | { __typename: "Author"; name: string; slug: string }
    )[];
  } | null;
  posts: PostSummary[];
}

export const HOME = `query Home($locales: [Locale!]) {
  page(where: { slug: "home" }, locales: $locales) {
    id title ${BLOCKS}
    featured {
      __typename
      ... on Post { title slug excerpt }
      ... on Author { name slug }
    }
  }
  posts(first: 3, orderBy: publishedOn_DESC, locales: $locales) { ${POST_SUMMARY} }
}`;

export interface BlogData {
  posts: PostSummary[];
}

export const BLOG = `query Blog($where: PostWhereInput, $locales: [Locale!]) {
  posts(where: $where, orderBy: publishedOn_DESC, first: 50, locales: $locales) { ${POST_SUMMARY} }
}`;

export interface PostData {
  post: {
    id: string;
    title: string;
    excerpt: string | null;
    /** `references` are the entries the body embeds (authors), for rendering embeds. */
    body: {
      json: RichTextNode;
      references: { id: string; name: string; bio: string | null }[];
    } | null;
    publishedOn: string | null;
    readingMinutes: number | null;
    rating: number | null;
    category: string | null;
    difficulty: string | null;
    platforms: string[];
    tags: string[];
    localizations: string[];
    seo: { metaTitle: string | null; metaDescription: string | null } | null;
    author: {
      name: string;
      bio: string | null;
      website: string | null;
      avatarColor: string | null;
    } | null;
    relatedPosts: { title: string; slug: string }[];
    coverImage: Image | null;
  } | null;
}

export const POST = `query Post($slug: String!, $locales: [Locale!]) {
  post(where: { slug: $slug }, locales: $locales) {
    id title excerpt publishedOn readingMinutes rating category difficulty
    body { json references { ... on Author { id name bio } } }
    platforms tags localizations
    seo { metaTitle metaDescription }
    author { name bio website avatarColor }
    relatedPosts { title slug }
    coverImage ${IMAGE("width: 1200, height: 630, format: WEBP")}
  }
}`;

export interface EventSummary {
  name: string;
  slug: string;
  startsAt: string;
  endsAt: string | null;
  online: boolean | null;
  ticketPrice: number | null;
  capacity: number | null;
  registrationUrl: string | null;
  venue: { latitude: number; longitude: number } | null;
  speakers: { name: string }[];
}

export interface EventsData {
  upcoming: EventSummary[];
  past: EventSummary[];
}

const EVENT = `name slug startsAt endsAt online ticketPrice capacity registrationUrl
  venue { latitude longitude } speakers { name }`;

export const EVENTS = `query Events($now: DateTime!, $locales: [Locale!]) {
  upcoming: events(where: { startsAt_gte: $now }, orderBy: startsAt_ASC, locales: $locales) { ${EVENT} }
  past: events(where: { startsAt_lt: $now }, orderBy: startsAt_DESC, locales: $locales) { ${EVENT} }
}`;

export interface PageData {
  page: { id: string; title: string; blocks: Block[] } | null;
}

export const PAGE = `query Page($slug: String!, $locales: [Locale!]) {
  page(where: { slug: $slug }, locales: $locales) { id title ${BLOCKS} }
}`;
