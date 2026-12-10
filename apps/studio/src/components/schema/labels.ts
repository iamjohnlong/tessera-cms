import type { FieldGroupKind, FieldType, ModelKind } from "@tessera/core";
import type { IconName } from "@tessera/ui";

export const KIND_LABELS: Record<ModelKind, string> = {
  model: "Model",
  singleton: "Singleton",
  component: "Component",
};

/** How each kind of model reads in the schema list and the kind picker. */
export const KIND_META: Record<
  ModelKind,
  { icon: IconName; group: string; description: string; empty: string }
> = {
  model: {
    icon: "box",
    group: "Models",
    description: "A collection of entries, like posts or products.",
    empty: "No models yet",
  },
  component: {
    icon: "layers",
    group: "Components",
    description: "A reusable group of fields embedded in entries.",
    empty: "No components yet",
  },
  singleton: {
    icon: "appWindow",
    group: "Singletons",
    description: "Exactly one entry, like site settings or the home page.",
    empty: "No singletons yet",
  },
};

/** How each kind of field group reads in the builder and its kind picker. */
export const GROUP_KIND_META: Record<
  FieldGroupKind,
  { label: string; icon: IconName; description: string }
> = {
  tab: {
    label: "Tab",
    icon: "columns",
    description: "Its own tab above the fields.",
  },
  section: {
    label: "Section",
    icon: "list",
    description: "A titled block that can be collapsed.",
  },
};

export const TYPE_LABELS: Record<FieldType, string> = {
  string: "Single-line text",
  text: "Multi-line text",
  markdown: "Markdown",
  code: "Code",
  slug: "Slug",
  richText: "Rich text",
  int: "Integer",
  float: "Float",
  boolean: "Boolean",
  date: "Date",
  datetime: "Date & time",
  json: "JSON",
  color: "Color",
  location: "Location",
  enum: "Enumeration",
  reference: "Reference",
  component: "Component",
  email: "Email",
  url: "URL",
  asset: "Asset",
  taxonomy: "Taxonomy",
  remote: "Remote data",
  externalReference: "External reference",
};

/** Colour families for type chips, so related types read as related. */
export const TYPE_TONES = {
  text: "bg-indigo-50 text-indigo-600 ring-indigo-200/80 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-400/20",
  number:
    "bg-emerald-50 text-emerald-600 ring-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/20",
  choice:
    "bg-amber-50 text-amber-600 ring-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/20",
  time: "bg-rose-50 text-rose-600 ring-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-400/20",
  relation:
    "bg-sky-50 text-sky-600 ring-sky-200/80 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-400/20",
  media:
    "bg-fuchsia-50 text-fuchsia-600 ring-fuchsia-200/80 dark:bg-fuchsia-500/15 dark:text-fuchsia-300 dark:ring-fuchsia-400/20",
  data: "bg-zinc-100 text-zinc-600 ring-zinc-200 dark:bg-white/8 dark:text-zinc-300 dark:ring-white/10",
};

/** The type picker's sections, in order. */
export const TYPE_GROUPS = {
  text: "Text",
  number: "Numbers & choices",
  time: "Dates & places",
  relation: "Relations & media",
  data: "Structured data",
} as const;

/** Each field type's icon, colour, picker section and one-line explanation. */
export const TYPE_META: Record<
  FieldType,
  {
    icon: IconName;
    tone: keyof typeof TYPE_TONES;
    group: keyof typeof TYPE_GROUPS;
    description: string;
  }
> = {
  string: { icon: "type", tone: "text", group: "text", description: "Titles, names, short text" },
  text: { icon: "alignLeft", tone: "text", group: "text", description: "Plain paragraphs" },
  richText: {
    icon: "alignLeft",
    tone: "text",
    group: "text",
    description: "Formatted text with embeds",
  },
  markdown: {
    icon: "fileText",
    tone: "text",
    group: "text",
    description: "Text written in Markdown",
  },
  slug: { icon: "globe", tone: "text", group: "text", description: "URL-friendly identifier" },
  email: { icon: "send", tone: "text", group: "text", description: "A validated email address" },
  url: { icon: "externalLink", tone: "text", group: "text", description: "A web address" },
  int: { icon: "hash", tone: "number", group: "number", description: "Whole numbers" },
  float: { icon: "hash", tone: "number", group: "number", description: "Decimal numbers" },
  boolean: { icon: "toggleLeft", tone: "choice", group: "number", description: "Yes or no" },
  enum: {
    icon: "list",
    tone: "choice",
    group: "number",
    description: "One of a fixed set of values",
  },
  taxonomy: {
    icon: "tag",
    tone: "choice",
    group: "number",
    description: "Terms from a taxonomy tree",
  },
  color: { icon: "sparkles", tone: "choice", group: "number", description: "A hex colour" },
  date: { icon: "calendar", tone: "time", group: "time", description: "A calendar day" },
  datetime: { icon: "clock", tone: "time", group: "time", description: "A moment in UTC" },
  location: { icon: "mapPin", tone: "time", group: "time", description: "Latitude and longitude" },
  reference: {
    icon: "link",
    tone: "relation",
    group: "relation",
    description: "Links to other entries",
  },
  asset: {
    icon: "image",
    tone: "media",
    group: "relation",
    description: "Images, video and files",
  },
  component: {
    icon: "layers",
    tone: "relation",
    group: "relation",
    description: "Embedded groups of fields",
  },
  json: { icon: "braces", tone: "data", group: "data", description: "Any JSON value" },
  code: {
    icon: "terminal",
    tone: "data",
    group: "data",
    description: "Source code in one language, highlighted",
  },
  remote: {
    icon: "database",
    tone: "data",
    group: "data",
    description: "Data fetched from a REST or GraphQL API",
  },
  externalReference: {
    icon: "box",
    tone: "relation",
    group: "relation",
    description: "A record picked from an external API",
  },
};
