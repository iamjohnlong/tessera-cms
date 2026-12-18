import { DOCS } from "./docs.gen";

/**
 * Tessera's own documentation for the Copilot's readDocs (convex/copilot.ts): README.md and
 * docs/*.md as bundled by scripts/bundle-docs.mjs. Pages are named by file ("VISUAL-EDITING.md"),
 * sections by the anchor a docs link uses (`#setting-up-a-frontend`).
 */

/** Pages longer than this come back as an outline, to read a section at a time. */
const PAGE_LIMIT = 30_000;
/** Search results, and how much of each section they hold. */
const RESULTS = 4;
const RESULT_LIMIT = 4_000;

interface Section {
  page: string;
  /** The page's H1. */
  title: string;
  heading: string;
  id: string;
  depth: number;
  /** The section's own text, from its heading to the next heading of depth 1-3. */
  text: string;
  /** The text with its subsections. */
  full: string;
}

interface Page {
  name: string;
  title: string;
  markdown: string;
  sections: Section[];
}

/** GitHub's heading anchors, which links between the docs use (as apps/docs/docsPlugin.ts). */
function anchor(heading: string): string {
  return heading
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

/** A heading's text without inline Markdown, as GitHub renders it. */
function headingText(markdown: string): string {
  return markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*]/g, "")
    .trim();
}

function parse(file: string, markdown: string): Page {
  const name = file.replace(/^docs\//, "");
  const lines = markdown.split("\n");
  const starts: { line: number; depth: number; heading: string }[] = [];
  let fence: string | null = null;
  lines.forEach((line, index) => {
    const marker = /^\s*(```|~~~)/.exec(line)?.[1];
    if (marker) fence = fence === null ? marker : fence === marker ? null : fence;
    const match = fence === null && !marker ? /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line) : null;
    if (match?.[1] && match[2]) {
      starts.push({ line: index, depth: match[1].length, heading: headingText(match[2]) });
    }
  });
  const title = starts.find((start) => start.depth === 1)?.heading ?? name;
  const seen = new Map<string, number>();
  const sections = starts.map((start, index): Section => {
    let id = anchor(start.heading);
    const count = seen.get(id) ?? 0;
    seen.set(id, count + 1);
    if (count > 0) id = `${id}-${count}`;
    const next = starts[index + 1]?.line ?? lines.length;
    const after = starts.slice(index + 1).find((later) => later.depth <= start.depth);
    return {
      page: name,
      title,
      heading: start.heading,
      id,
      depth: start.depth,
      text: lines.slice(start.line, next).join("\n").trim(),
      full: lines
        .slice(start.line, after?.line ?? lines.length)
        .join("\n")
        .trim(),
    };
  });
  return { name, title, markdown, sections };
}

let parsed: Page[] | undefined;
function pages(): Page[] {
  parsed ??= DOCS.map((doc) => parse(doc.file, doc.markdown));
  return parsed;
}

/** The pages' names, for the tool's description. */
export const DOC_PAGES = DOCS.map((doc) => doc.file.replace(/^docs\//, ""));

/** "./INSTALLING.md", "docs/installing", "INSTALLING.md#script-files" → the page. */
function findPage(reference: string): Page | undefined {
  const name = reference
    .split("#")[0]
    ?.trim()
    .replace(/^(\.{1,2}\/)+/, "")
    .replace(/^docs\//i, "")
    .replace(/\.md$/i, "")
    .toUpperCase();
  return pages().find((page) => page.name.replace(/\.md$/, "").toUpperCase() === name);
}

const STOP_WORDS = new Set(
  "about add and are can did does doing for from get going has have how into its let make need not set should that the then this use using want was what when where which who why will with you your".split(
    " ",
  ),
);

/** Endings stripped from a query's words, so a word matches its other forms (as a prefix). */
const SUFFIXES = ["ations", "ation", "ing", "ies", "ed", "es", "s", "e"];

function stem(word: string): string {
  const suffix = SUFFIXES.find((end) => word.endsWith(end) && word.length - end.length >= 4);
  return suffix ? word.slice(0, -suffix.length) : word;
}

/**
 * A query's words that say what it's about, stemmed. URLs go first: the person's own site says
 * nothing about which docs to read.
 */
function terms(query: string): string[] {
  const words =
    query
      .replace(/\b(https?:\/\/|www\.)\S+/gi, " ")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  const kept = words.filter((word) => word.length > 2 && !STOP_WORDS.has(word)).map(stem);
  return [...new Set(kept)];
}

function occurrences(text: string, term: string): number {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.match(new RegExp(`\\b${escaped}`, "gi"))?.length ?? 0;
}

/**
 * Sections that match more of the query's terms first. A term counts for more in a heading or the
 * page's title than in the text, and for more the fewer sections hold it: "webhook" says more
 * about where to look than "post". Matches in a long section's text count for less, or the longest
 * sections would match every query.
 */
function search(query: string) {
  const wanted = terms(query);
  if (wanted.length === 0) return [];
  const sections = pages().flatMap((page) => page.sections);
  const average = sections.reduce((sum, section) => sum + section.text.length, 0) / sections.length;
  const hits = sections.map((section) => {
    const damping = Math.sqrt(Math.max(1, section.text.length / average));
    return wanted.map((term) => {
      const inText = occurrences(section.text, term);
      return {
        heading: occurrences(section.heading, term) > 0 ? 3 : 0,
        title: occurrences(section.title, term) > 0 ? 2 : 0,
        text: inText > 0 ? (1 + Math.log(inText)) / damping : 0,
      };
    });
  });
  const weights = wanted.map((_, index) => {
    const holding = hits.filter((hit) => hit[index] && hit[index].text > 0).length;
    return Math.log(1 + sections.length / Math.max(holding, 1));
  });
  const scored = sections.map((section, index) => {
    let score = 0;
    let matched = 0;
    hits[index]?.forEach((hit, term) => {
      const termScore = hit.heading + hit.title + hit.text;
      if (termScore > 0) matched += 1;
      score += termScore * (weights[term] ?? 0);
    });
    return { section, score: score * matched };
  });
  return scored
    .filter((result) => result.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, RESULTS)
    .map(({ section }) => ({
      page: section.page,
      section: section.id,
      heading: section.heading,
      text:
        section.text.length > RESULT_LIMIT
          ? `${section.text.slice(0, RESULT_LIMIT)}\n… (cut: read the section for the rest)`
          : section.text,
    }));
}

/**
 * The Copilot's readDocs: `query` searches the docs for the sections that match it best; `page`
 * reads a page (an outline when it's long), `page` and `section` one section with its subsections.
 */
export function readDocs(input: { query?: unknown; page?: unknown; section?: unknown }) {
  const text = (value: unknown) =>
    typeof value === "string" && value.trim() ? value.trim() : undefined;
  const pageName = text(input.page);
  if (pageName) {
    const page = findPage(pageName);
    if (!page)
      return { error: `There's no page "${pageName}". The pages: ${DOC_PAGES.join(", ")}.` };
    const sectionName = text(input.section) ?? text(pageName.split("#")[1]);
    if (sectionName) {
      const wanted = sectionName.replace(/^#/, "").toLowerCase();
      const section = page.sections.find(
        (candidate) => candidate.id === wanted || candidate.heading.toLowerCase() === wanted,
      );
      if (!section) {
        const ids = page.sections.map((candidate) => candidate.id).join(", ");
        return { error: `${page.name} has no section "${sectionName}". Its sections: ${ids}.` };
      }
      return { page: page.name, section: section.id, text: section.full };
    }
    if (page.markdown.length <= PAGE_LIMIT) return { page: page.name, text: page.markdown };
    return {
      page: page.name,
      title: page.title,
      note: "The page is long: read the sections you need by id.",
      outline: page.sections.map(({ id, heading, depth }) => ({ id, heading, depth })),
    };
  }
  const query = text(input.query);
  if (!query) return { error: "Give a query to search the docs, or a page to read." };
  const results = search(query);
  return results.length > 0
    ? { results }
    : { results, note: `Nothing in the docs matches. The pages: ${DOC_PAGES.join(", ")}.` };
}
