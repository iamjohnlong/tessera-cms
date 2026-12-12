import type { FieldDef, ModelDef, SchemaSnapshot } from "@tessera-cms/core";
import type { BundleAsset, BundleEntry } from "./bundle";
import {
  copyStage,
  DEFAULT_STAGES,
  DRAFT,
  type ImportResult,
  makeBundle,
  PUBLISHED,
  type SchemaMapping,
  setValue,
} from "./importer";
import { childrenNamed, type MarkupElement, parseMarkup, textOf } from "./markup";
import { htmlToRichText } from "./richText";
import { type BuiltEnumeration, SchemaBuilder } from "./schemaBuilder";
import { coerceScalar, Warnings } from "./values";

/**
 * WordPress: a WXR file (Tools → Export). Posts and pages become entries with their HTML as rich
 * text; authors become entries of an Author model; categories and tags become entries of their
 * own models (or enumerations, with `taxonomies: "enum"`); attachments become assets, and a
 * post's featured image an asset field. Published posts are published; drafts, pending and
 * private posts stay drafts; trashed ones are left out.
 */

export interface WordPressOptions {
  /** Categories and tags as models (default), or as enumerations. */
  taxonomies?: "model" | "enum";
  /** The locale content is in; WXR doesn't say. Default `en`. */
  locale?: string;
}

const first = (element: MarkupElement | undefined, name: string) =>
  element ? childrenNamed(element, name)[0] : undefined;
const text = (element: MarkupElement | undefined, name: string) =>
  textOf(first(element, name)).trim();

const MIME_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  zip: "application/zip",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** Paragraphs for classic-editor content, which has blank lines instead of `<p>` tags. */
function autoParagraphs(html: string): string {
  if (/<(p|div|h[1-6]|ul|ol|blockquote|pre|table|figure)\b/i.test(html)) return html;
  return html
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/** `2026-03-01 10:00:00` (GMT) as an ISO date-time; WordPress writes zeros when unset. */
function gmtDate(value: string): string | undefined {
  if (!value || value.startsWith("0000")) return undefined;
  const iso = coerceScalar("datetime", `${value.replace(" ", "T")}Z`);
  return typeof iso === "string" ? iso : undefined;
}

interface WordPressSchema {
  schema: SchemaSnapshot;
  author: { model: ModelDef; fields: Record<"name" | "login" | "email", FieldDef> };
  terms: Record<
    "category" | "post_tag",
    | {
        kind: "model";
        model: ModelDef;
        fields: Record<"name" | "slug" | "description" | "parent", FieldDef>;
      }
    | { kind: "enum"; built: BuiltEnumeration }
  >;
  post: { model: ModelDef; fields: Record<string, FieldDef> };
  page: { model: ModelDef; fields: Record<string, FieldDef> };
}

function mapSchema(channel: MarkupElement, options: WordPressOptions): WordPressSchema {
  const builder = new SchemaBuilder();
  const authorModel = builder.model("Author");
  const name = builder.field(authorModel, "name", "string", { required: true });
  const author = {
    model: authorModel,
    fields: {
      name,
      login: builder.field(authorModel, "login", "string", { unique: true }),
      email: builder.field(authorModel, "email", "email"),
    },
  };
  builder.title(authorModel, name);

  const taxonomy = (
    domain: "category" | "post_tag",
    label: string,
  ): WordPressSchema["terms"]["category"] => {
    if (options.taxonomies === "enum") {
      const values =
        domain === "category"
          ? childrenNamed(channel, "wp:category").map((category) => ({
              value: text(category, "wp:category_nicename"),
              label: text(category, "wp:cat_name"),
            }))
          : childrenNamed(channel, "wp:tag").map((tag) => ({
              value: text(tag, "wp:tag_slug"),
              label: text(tag, "wp:tag_name"),
            }));
      return { kind: "enum", built: builder.enumeration(label, values) };
    }
    const model = builder.model(label);
    const termName = builder.field(model, "name", "string", { required: true });
    builder.title(model, termName);
    return {
      kind: "model",
      model,
      fields: {
        name: termName,
        slug: builder.field(model, "slug", "slug", { unique: true, slugSource: termName }),
        description: builder.field(model, "description", "text"),
        parent: builder.field(model, "parent", "reference", { targets: [model] }),
      },
    };
  };
  const terms = {
    category: taxonomy("category", "Category"),
    post_tag: taxonomy("post_tag", "Tag"),
  };

  const contentModel = (label: string, kind: "post" | "page") => {
    const model = builder.model(label);
    const title = builder.field(model, "title", "string", { required: true });
    builder.title(model, title);
    const fields: Record<string, FieldDef> = {
      title,
      slug: builder.field(model, "slug", "slug", { unique: true, slugSource: title }),
      content: builder.field(model, "content", "richText"),
      excerpt: builder.field(model, "excerpt", "text"),
      date: builder.field(model, "date", "datetime", { filterable: true }),
      author: builder.field(model, "author", "reference", { targets: [author.model] }),
      featuredImage: builder.field(model, "featuredImage", "asset", { mimeTypes: ["image/*"] }),
    };
    if (kind === "post") {
      for (const [key, label] of [
        ["category", "categories"],
        ["post_tag", "tags"],
      ] as const) {
        const term = terms[key];
        fields[label] =
          term.kind === "model"
            ? builder.field(model, label, "reference", { list: true, targets: [term.model] })
            : builder.field(model, label, "enum", {
                list: true,
                enumeration: term.built.enumeration,
              });
      }
      fields.sticky = builder.field(model, "sticky", "boolean");
    } else {
      fields.parent = builder.field(model, "parent", "reference", { targets: [model] });
      fields.menuOrder = builder.field(model, "menuOrder", "int");
    }
    return { model, fields };
  };
  const post = contentModel("Post", "post");
  const page = contentModel("Page", "page");
  return { schema: builder.build(), author, terms, post, page };
}

function channelOf(xml: string): MarkupElement {
  const root = parseMarkup(xml, { xml: true });
  const channel = first(first(root, "rss"), "channel");
  if (!channel) throw new Error("This isn't a WordPress export (WXR): it has no <rss><channel>");
  return channel;
}

/** The models a WXR file maps to, without the content. */
export function wordpressSchema(xml: string, options: WordPressOptions = {}): SchemaMapping {
  return { schema: mapSchema(channelOf(xml), options).schema, warnings: [] };
}

/** Converts a WordPress export (WXR) into a bundle. */
export function importWordPress(xml: string, options: WordPressOptions = {}): ImportResult {
  const channel = channelOf(xml);
  const locale = options.locale ?? "en";
  const warnings = new Warnings();
  const mapped = mapSchema(channel, options);
  const entries: BundleEntry[] = [];
  const published = (entry: BundleEntry) => copyStage(entry, DRAFT, PUBLISHED);
  const newEntry = (id: string, model: ModelDef): BundleEntry => {
    const entry: BundleEntry = { id, model: model.apiId, documents: { [DRAFT]: { "*": {} } } };
    entries.push(entry);
    return entry;
  };
  const set = (entry: BundleEntry, field: FieldDef | undefined, value: unknown) => {
    if (field && value !== undefined && value !== "") setValue(entry, DRAFT, field, locale, value);
  };

  const authorIds = new Map<string, string>();
  for (const author of childrenNamed(channel, "wp:author")) {
    const login = text(author, "wp:author_login");
    if (!login) continue;
    const id = `author:${login}`;
    authorIds.set(login, id);
    const entry = newEntry(id, mapped.author.model);
    const { fields } = mapped.author;
    set(entry, fields.name, text(author, "wp:author_display_name") || login);
    set(entry, fields.login, login);
    set(entry, fields.email, coerceScalar("email", text(author, "wp:author_email")));
    published(entry);
  }

  const termIds: Record<"category" | "post_tag", Map<string, string>> = {
    category: new Map(),
    post_tag: new Map(),
  };
  const termSources = [
    ...childrenNamed(channel, "wp:category").map((term) => ({
      domain: "category" as const,
      slug: text(term, "wp:category_nicename"),
      name: text(term, "wp:cat_name"),
      description: text(term, "wp:category_description"),
      parent: text(term, "wp:category_parent"),
    })),
    ...childrenNamed(channel, "wp:tag").map((term) => ({
      domain: "post_tag" as const,
      slug: text(term, "wp:tag_slug"),
      name: text(term, "wp:tag_name"),
      description: text(term, "wp:tag_description"),
      parent: "",
    })),
  ];
  for (const term of termSources) {
    const target = mapped.terms[term.domain];
    if (!term.slug) continue;
    if (target.kind === "enum") {
      const apiId = target.built.values.get(term.slug);
      if (apiId) termIds[term.domain].set(term.slug, apiId);
      continue;
    }
    const id = `${term.domain === "category" ? "category" : "tag"}:${term.slug}`;
    termIds[term.domain].set(term.slug, id);
    const entry = newEntry(id, target.model);
    set(entry, target.fields.name, term.name || term.slug);
    set(entry, target.fields.slug, coerceScalar("slug", term.slug));
    set(entry, target.fields.description, term.description);
    if (term.parent) set(entry, target.fields.parent, `category:${term.parent}`);
    published(entry);
  }

  const items = childrenNamed(channel, "item");
  const assets: BundleAsset[] = [];
  const assetIds = new Set<string>();
  for (const item of items) {
    if (text(item, "wp:post_type") !== "attachment") continue;
    const url = text(item, "wp:attachment_url") || text(item, "guid");
    const id = text(item, "wp:post_id");
    if (!url || !id) continue;
    const meta = postMeta(item);
    const fileName = decodeURIComponent(url.split("?")[0]?.split("/").at(-1) ?? id);
    const extension = fileName.split(".").at(-1)?.toLowerCase() ?? "";
    const title = text(item, "title");
    const alt = meta.get("_wp_attachment_image_alt");
    assets.push({
      id,
      fileName,
      mimeType: MIME_TYPES[extension] ?? "application/octet-stream",
      url,
      title: title ? { [locale]: title } : {},
      alt: alt ? { [locale]: alt } : {},
    });
    assetIds.add(id);
  }

  const skippedTypes = new Map<string, number>();
  for (const item of items) {
    const type = text(item, "wp:post_type");
    if (type === "attachment") continue;
    const target = type === "post" ? mapped.post : type === "page" ? mapped.page : undefined;
    if (!target) {
      skippedTypes.set(type, (skippedTypes.get(type) ?? 0) + 1);
      continue;
    }
    const status = text(item, "wp:status");
    if (status === "trash" || status === "auto-draft" || status === "inherit") continue;
    const id = `${type}:${text(item, "wp:post_id")}`;
    const entry = newEntry(id, target.model);
    const { fields } = target;
    const meta = postMeta(item);
    set(entry, fields.title, text(item, "title") || "(untitled)");
    set(entry, fields.slug, coerceScalar("slug", text(item, "wp:post_name")));
    const html = textOf(first(item, "content:encoded"));
    set(
      entry,
      fields.content,
      html.trim() ? htmlToRichText(autoParagraphs(html), warnings) : undefined,
    );
    set(entry, fields.excerpt, text(item, "excerpt:encoded"));
    set(entry, fields.date, gmtDate(text(item, "wp:post_date_gmt")));
    set(entry, fields.author, authorIds.get(text(item, "dc:creator")));
    const thumbnail = meta.get("_thumbnail_id");
    set(entry, fields.featuredImage, thumbnail && assetIds.has(thumbnail) ? thumbnail : undefined);
    if (type === "post") {
      for (const [domain, field] of [
        ["category", "categories"],
        ["post_tag", "tags"],
      ] as const) {
        const values = childrenNamed(item, "category")
          .filter((category) => category.attrs.domain === domain)
          .flatMap((category) => {
            const value = termIds[domain].get(category.attrs.nicename ?? "");
            return value ? [value] : [];
          });
        set(entry, fields[field], values.length > 0 ? values : undefined);
      }
      set(entry, fields.sticky, text(item, "wp:is_sticky") === "1");
    } else {
      const parent = text(item, "wp:post_parent");
      set(entry, fields.parent, parent && parent !== "0" ? `page:${parent}` : undefined);
      set(entry, fields.menuOrder, coerceScalar("int", text(item, "wp:menu_order")));
    }
    if (status === "publish") published(entry);
  }
  for (const [type, count] of skippedTypes) {
    warnings.add(`Skipped ${count} item(s) of post type "${type}"`);
  }

  const site = text(channel, "wp:base_blog_url") || text(channel, "link") || text(channel, "title");
  return {
    bundle: makeBundle({
      source: { kind: "wordpress", id: `wordpress:${site}` },
      schema: mapped.schema,
      environment: {
        defaultLocale: locale,
        locales: [{ code: locale, displayName: locale, fallbacks: [] }],
        stages: DEFAULT_STAGES,
      },
      entries,
      assets,
    }),
    warnings: warnings.list(),
  };
}

function postMeta(item: MarkupElement): Map<string, string> {
  return new Map(
    childrenNamed(item, "wp:postmeta").map((meta) => [
      text(meta, "wp:meta_key"),
      text(meta, "wp:meta_value"),
    ]),
  );
}
