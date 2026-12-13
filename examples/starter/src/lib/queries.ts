/**
 * The site's GraphQL queries. `tessera typegen` (`pnpm typegen`) checks them against the
 * environment's schema and writes their types to `tessera.gen.ts`: `graphql()` returns each
 * query typed by its text, so `request` and `subscribe` know their results and variables.
 * Run it again after changing a query or the schema.
 */
import { type BlocksFragment, graphql } from "./tessera.gen";

export const CALL_TO_ACTION = graphql(`fragment CallToActionFields on CallToAction {
  label url style
}`);

export const BLOCKS = graphql(`fragment Blocks on Page {
  blocks {
    __typename
    ... on Hero { heading subheading backgroundColor { css } cta { ...CallToActionFields } }
    ... on Quote { text attribution }
    ... on Gallery { imageUrls caption }
    ... on CallToAction { ...CallToActionFields }
  }
}`);

/** One block of a page's block list. */
export type Block = NonNullable<BlocksFragment["blocks"]>[number];

/**
 * An image asset for the `Image` component: its stable URL (resized by Vercel Image Optimization
 * on Vercel), what it needs to reserve its space and show a preview, and its focal point.
 */
export const IMAGE = graphql(`fragment Image on Asset {
  url mimeType alt width height lqip dominantColor focalPoint { x y }
}`);

export const POST_SUMMARY = graphql(`fragment PostSummary on Post {
  id title slug excerpt publishedOn category readingMinutes tags author { name }
  coverImage { ...Image srcSet(widths: [320, 640, 960], transform: { width: 640, height: 336, format: WEBP }) }
}`);

export const LAYOUT = graphql(`query Layout($locales: [Locale!]) {
  siteSettings(locales: $locales) {
    siteName tagline primaryColor { css } socialLinks
    footerCta { ...CallToActionFields }
  }
  pages(where: { showInNavigation: true }, orderBy: navigationOrder_ASC, locales: $locales) {
    title slug
  }
}`);

export const HOME = graphql(`query Home($locales: [Locale!]) {
  page(where: { slug: "home" }, locales: $locales) {
    id title ...Blocks
    featured {
      __typename
      ... on Post { title slug excerpt }
      ... on Author { name slug }
    }
  }
  posts(first: 3, orderBy: publishedOn_DESC, locales: $locales) { ...PostSummary }
}`);

export const BLOG = graphql(`query Blog($where: PostWhereInput, $locales: [Locale!]) {
  posts(where: $where, orderBy: publishedOn_DESC, first: 50, locales: $locales) { ...PostSummary }
}`);

export const POST = graphql(`query Post($slug: String!, $locales: [Locale!]) {
  post(where: { slug: $slug }, locales: $locales) {
    id title excerpt publishedOn readingMinutes rating category difficulty
    body {
      json references { id name bio }
      assets { id url mimeType fileName alt width height srcSet }
      components { __typename ... on Callout { id title body } }
    }
    platforms tags localizations
    seo { metaTitle metaDescription }
    author { name bio website avatarColor { css } }
    relatedPosts { title slug }
    coverImage { ...Image srcSet(transform: { width: 1200, height: 630, format: WEBP }) }
  }
}`);

export const EVENT_SUMMARY = graphql(`fragment EventSummary on Event {
  name slug startsAt endsAt online ticketPrice capacity registrationUrl
  venue { latitude longitude } speakers { name }
}`);

export const EVENTS = graphql(`query Events($now: DateTime!, $locales: [Locale!]) {
  upcoming: events(where: { startsAt_gte: $now }, orderBy: startsAt_ASC, locales: $locales) {
    ...EventSummary
  }
  past: events(where: { startsAt_lt: $now }, orderBy: startsAt_DESC, locales: $locales) {
    ...EventSummary
  }
}`);

export const PAGE = graphql(`query Page($slug: String!, $locales: [Locale!]) {
  page(where: { slug: $slug }, locales: $locales) { id title ...Blocks }
}`);

/** The field-type showcase (`SweepAll`): one field of every type, see `/sweep`. */
export const SWEEP_SUMMARY = graphql(`fragment SweepSummary on SweepAll {
  id title slug summary level featured startsAt
  accent { css }
  cover { ...Image srcSet(widths: [320, 640, 960], transform: { width: 640, height: 336, format: WEBP }) }
}`);

export const SWEEPS = graphql(`query Sweeps($locales: [Locale!]) {
  sweepAlls(orderBy: updatedAt_DESC, first: 50, locales: $locales) { ...SweepSummary }
}`);

export const SWEEP = graphql(`query Sweep($slug: String!, $locales: [Locale!]) {
  sweepAll(where: { slug: $slug }, locales: $locales) {
    id title summary notes slug localizations
    content {
      json references { id name bio }
      assets { id url mimeType fileName alt width height srcSet }
      components { __typename ... on SweepBlock { id heading body } }
    }
    count price featured eventDay startsAt
    accent { hex css }
    place { latitude longitude }
    contact website meta snippet level levels
    author { name bio website avatarColor { css } }
    related { title slug }
    sweepAllsRelatedFrom { title slug }
    block { heading body }
    blocks {
      __typename
      ... on SweepBlock { heading body }
      ... on Callout { title body }
    }
    cover { ...Image srcSet(transform: { width: 1200, height: 630, format: WEBP }) }
  }
}`);
