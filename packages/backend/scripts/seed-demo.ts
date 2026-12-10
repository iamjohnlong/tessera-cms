/**
 * Fills a project with a kitchen sink of content: every field type, all three model kinds,
 * references (single, list, union), components (single, list, modular), enumerations,
 * localized fields with German translations, and entries in every publishing state.
 *
 * Runs against a live deployment through the public API, signed in as a member who may change
 * the schema. Safe to re-run: existing models, fields and entries (matched by apiId and slug)
 * are kept.
 *
 *   TESSERA_USERNAME=owner TESSERA_PASSWORD=… pnpm --filter @tessera/backend seed:demo [slug]
 */

import { crc32, deflateSync } from "node:zlib";
import type {
  EnumerationDef,
  FieldDef,
  FieldType,
  ModelDef,
  SchemaOp,
  SchemaSnapshot,
} from "@tessera/core";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";
import type { Id } from "../convex/_generated/dataModel.js";

const url = process.env.VITE_CONVEX_URL ?? process.env.CONVEX_URL;
const username = process.env.TESSERA_USERNAME;
const password = process.env.TESSERA_PASSWORD;
const projectSlug = process.argv[2] ?? "demo";
if (!url || !username || !password) {
  throw new Error("Set VITE_CONVEX_URL, TESSERA_USERNAME and TESSERA_PASSWORD");
}

const client = new ConvexHttpClient(url);
const signIn = await client.mutation(api.auth.signInWithUsernamePassword, { username, password });
if (signIn.status !== "complete")
  throw new Error(`Sign-in failed: ${JSON.stringify(signIn.userError)}`);
client.setAuth(signIn.tokens.accessToken);

const { project } = await client.query(api.projects.getBySlug, { slug: projectSlug });
const environments = await client.query(api.environments.listByProject, { projectId: project._id });
const environment = environments.find((candidate) => candidate.apiId === "main");
if (!environment) throw new Error(`Project ${projectSlug} has no main environment`);
const environmentId = environment._id;
console.log(`Seeding ${project.name} / ${environment.displayName} at ${url}`);

// ── Locales ──────────────────────────────────────────────────────────────────────────────────
if (!environment.locales.some((locale) => locale.code === "de")) {
  await client.mutation(api.environments.updateLocales, {
    environmentId,
    defaultLocale: environment.defaultLocale,
    locales: [
      ...environment.locales.map(({ code, displayName, fallbacks }) => ({
        code,
        displayName,
        fallbacks,
      })),
      { code: "de", displayName: "German", fallbacks: [environment.defaultLocale] },
    ],
  });
  console.log("Added locale de");
}

// ── Schema ───────────────────────────────────────────────────────────────────────────────────
const randomId = (prefix: string) =>
  `${prefix}_${Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("")}`;

const humanize = (apiId: string) =>
  apiId.replace(/([A-Z])/g, " $1").replace(/^./, (first) => first.toUpperCase());

const field = (apiId: string, type: FieldType, extra: Partial<FieldDef> = {}): FieldDef => ({
  id: randomId("fld"),
  apiId,
  displayName: humanize(apiId),
  type,
  list: false,
  required: false,
  unique: false,
  localized: false,
  visibility: "readWrite",
  filterable: false,
  searchable: false,
  ...extra,
});

const { snapshot } = await client.query(api.models.getSnapshot, { environmentId });
const current: SchemaSnapshot = snapshot;
const ops: SchemaOp[] = [];

/** Creates the enumeration, or adds the values it is missing. Returns its id. */
const enumerationId = (apiId: string, values: string[]): string => {
  const enumValue = (value: string) => ({
    id: randomId("val"),
    apiId: value,
    displayName: humanize(value),
  });
  const existing = current.enumerations.find((e) => e.apiId === apiId);
  if (existing) {
    const missing = values.filter((value) => !existing.values.some((have) => have.apiId === value));
    if (missing.length > 0) {
      ops.push({
        op: "updateEnumeration",
        enumerationId: existing.id,
        patch: { values: [...existing.values, ...missing.map(enumValue)] },
      });
    }
    return existing.id;
  }
  const enumeration: EnumerationDef = {
    id: randomId("enm"),
    apiId,
    displayName: humanize(apiId),
    values: values.map(enumValue),
  };
  ops.push({ op: "createEnumeration", enumeration });
  return enumeration.id;
};

/** Models created by this run, so a later call can add fields that reference them. */
const created = new Map<string, ModelDef>();

/** Creates the model, or adds the fields it is missing. Returns its id. */
const ensureModel = (
  definition: Omit<ModelDef, "id" | "fields" | "titleFieldId"> & { titleField?: string },
  fields: FieldDef[],
): string => {
  const { titleField, ...model } = definition;
  const pending = created.get(model.apiId);
  if (pending) {
    pending.fields.push(...fields);
    return pending.id;
  }
  const existing = current.models.find((candidate) => candidate.apiId === model.apiId);
  if (existing) {
    for (const wanted of fields) {
      if (!existing.fields.some((have) => have.apiId === wanted.apiId)) {
        ops.push({ op: "addField", modelId: existing.id, field: wanted });
      }
    }
    return existing.id;
  }
  const title = fields.find((candidate) => candidate.apiId === titleField);
  const def: ModelDef = {
    ...model,
    id: randomId("mdl"),
    fields,
    ...(title ? { titleFieldId: title.id } : {}),
  };
  created.set(model.apiId, def);
  ops.push({ op: "createModel", model: def });
  return def.id;
};

const category = enumerationId("Category", ["News", "Guides", "Releases"]);
const difficulty = enumerationId("Difficulty", ["Beginner", "Intermediate", "Advanced"]);
const platform = enumerationId("Platform", ["Web", "iOS", "Android", "Desktop"]);
const buttonStyle = enumerationId("ButtonStyle", ["Primary", "Secondary", "Link"]);

const seo = ensureModel(
  { apiId: "Seo", pluralApiId: "Seos", displayName: "SEO", kind: "component" },
  [
    field("metaTitle", "string", { validations: { maxLength: 60 } }),
    field("metaDescription", "text", { validations: { maxLength: 160 } }),
    field("ogImageUrl", "url"),
    field("noIndex", "boolean"),
  ],
);
const callToAction = ensureModel(
  {
    apiId: "CallToAction",
    pluralApiId: "CallToActions",
    displayName: "Call to action",
    kind: "component",
  },
  [
    field("label", "string", { required: true }),
    field("url", "url", { required: true }),
    field("style", "enum", { config: { enumerationId: buttonStyle } }),
  ],
);
const quote = ensureModel(
  { apiId: "Quote", pluralApiId: "Quotes", displayName: "Quote", kind: "component" },
  [field("text", "text", { required: true }), field("attribution", "string")],
);
const gallery = ensureModel(
  { apiId: "Gallery", pluralApiId: "Galleries", displayName: "Gallery", kind: "component" },
  [
    field("imageUrls", "url", { list: true, validations: { minItems: 1, maxItems: 12 } }),
    field("caption", "string"),
  ],
);
const hero = ensureModel(
  { apiId: "Hero", pluralApiId: "Heroes", displayName: "Hero", kind: "component" },
  [
    field("heading", "string", { required: true }),
    field("subheading", "text"),
    field("backgroundColor", "color"),
    field("cta", "component", { config: { allowedComponentIds: [callToAction] } }),
  ],
);
// Rich text embeds (docs/RICH-TEXT.md): a component posts can place inside their body.
const callout = ensureModel(
  {
    apiId: "Callout",
    pluralApiId: "Callouts",
    displayName: "Callout",
    description: "A highlighted note inside rich text",
    kind: "component",
    titleField: "title",
  },
  [
    field("title", "string", { required: true, searchable: true }),
    field("body", "text", { searchable: true }),
  ],
);

const author = ensureModel(
  {
    apiId: "Author",
    pluralApiId: "Authors",
    displayName: "Author",
    kind: "model",
    titleField: "name",
  },
  [
    field("name", "string", { required: true, filterable: true, searchable: true }),
    field("slug", "slug", { unique: true, filterable: true }),
    field("email", "email"),
    field("website", "url"),
    field("bio", "markdown", { localized: true, searchable: true }),
    field("avatarColor", "color"),
    field("hometown", "location"),
    field("joinedOn", "date", { filterable: true }),
  ],
);
// Post exists in the demo already (title, slug, category); these are the fields it gains.
const postFields = [
  field("title", "string", { required: true, localized: true, filterable: true, searchable: true }),
  field("slug", "slug", { unique: true, filterable: true }),
  field("category", "enum", { filterable: true, config: { enumerationId: category } }),
  field("excerpt", "text", { localized: true, searchable: true, validations: { maxLength: 300 } }),
  field("body", "richText", {
    localized: true,
    searchable: true,
    config: {
      allowedModelIds: [author],
      allowedComponentIds: [callout],
      allowAssetEmbeds: true,
      allowedMimeTypes: ["image/*"],
    },
  }),
  field("readingMinutes", "int", { filterable: true, validations: { min: 1, max: 120 } }),
  field("rating", "float", { validations: { min: 0, max: 5 } }),
  field("featured", "boolean", { filterable: true }),
  field("publishedOn", "date", { filterable: true }),
  field("embargoUntil", "datetime"),
  field("difficulty", "enum", { filterable: true, config: { enumerationId: difficulty } }),
  field("platforms", "enum", { list: true, filterable: true, config: { enumerationId: platform } }),
  field("tags", "string", { list: true, filterable: true }),
  field("seo", "component", { config: { allowedComponentIds: [seo] } }),
  field("metadata", "json"),
  field("coverImage", "asset", { config: { allowedMimeTypes: ["image/*"] } }),
];
const post = ensureModel(
  { apiId: "Post", pluralApiId: "Posts", displayName: "Post", kind: "model", titleField: "title" },
  postFields,
);
ensureModel({ apiId: "Post", pluralApiId: "Posts", displayName: "Post", kind: "model" }, [
  field("author", "reference", { config: { allowedModelIds: [author] } }),
  field("relatedPosts", "reference", { list: true, config: { allowedModelIds: [post] } }),
]);
const page = ensureModel(
  { apiId: "Page", pluralApiId: "Pages", displayName: "Page", kind: "model", titleField: "title" },
  [
    field("title", "string", {
      required: true,
      localized: true,
      filterable: true,
      searchable: true,
    }),
    field("slug", "slug", { unique: true, filterable: true }),
    field("blocks", "component", {
      list: true,
      config: { allowedComponentIds: [hero, quote, gallery, callToAction] },
    }),
    field("seo", "component", { config: { allowedComponentIds: [seo] } }),
    field("showInNavigation", "boolean", { filterable: true }),
    field("navigationOrder", "int", { filterable: true }),
  ],
);
ensureModel({ apiId: "Page", pluralApiId: "Pages", displayName: "Page", kind: "model" }, [
  field("parent", "reference", { config: { allowedModelIds: [page] } }),
  field("featured", "reference", { list: true, config: { allowedModelIds: [post, author] } }),
]);
ensureModel(
  {
    apiId: "Event",
    pluralApiId: "Events",
    displayName: "Event",
    kind: "model",
    titleField: "name",
  },
  [
    field("name", "string", {
      required: true,
      localized: true,
      filterable: true,
      searchable: true,
    }),
    field("slug", "slug", { unique: true, filterable: true }),
    field("startsAt", "datetime", { required: true, filterable: true }),
    field("endsAt", "datetime"),
    field("venue", "location"),
    field("online", "boolean", { filterable: true }),
    field("capacity", "int", { validations: { min: 1 } }),
    field("ticketPrice", "float", { filterable: true, validations: { min: 0 } }),
    field("registrationUrl", "url"),
    field("speakers", "reference", { list: true, config: { allowedModelIds: [author] } }),
    field("platforms", "enum", { list: true, config: { enumerationId: platform } }),
  ],
);
ensureModel(
  {
    apiId: "SiteSettings",
    pluralApiId: "SiteSettingsEntries",
    displayName: "Site settings",
    kind: "singleton",
    titleField: "siteName",
  },
  [
    field("siteName", "string", { required: true }),
    field("tagline", "string", { localized: true }),
    field("primaryColor", "color"),
    field("logoUrl", "url"),
    field("contactEmail", "email"),
    field("socialLinks", "url", { list: true }),
    field("office", "location"),
    field("footerCta", "component", { config: { allowedComponentIds: [callToAction] } }),
    field("maintenanceMode", "boolean"),
    field("launchedAt", "datetime"),
    field("analytics", "json"),
  ],
);

if (ops.length > 0) {
  const changesetId = await client.mutation(api.changesets.propose, {
    environmentId,
    title: "Seed kitchen-sink demo schema",
    source: "code",
    ops,
  });
  await client.mutation(api.changesets.apply, { changesetId, confirmDestructive: false });
  console.log(`Applied ${ops.length} schema ops`);
}

// ── Content ──────────────────────────────────────────────────────────────────────────────────
type Data = Record<string, unknown>;

const doc = (...blocks: (string | [heading: string])[]) => ({
  type: "doc",
  content: blocks.map((block) =>
    typeof block === "string"
      ? { type: "paragraph", content: [{ type: "text", text: block }] }
      : { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: block[0] }] },
  ),
});
const component = (name: string, data: Data) => ({ component: name, data });

/**
 * Creates an entry (English first), adds German values, and publishes it when asked. A later
 * `draftEdit` leaves the draft ahead of what's published. An existing entry with the same slug
 * is reused.
 */
async function entry(
  modelApiId: string,
  en: Data,
  options: { de?: Data; publish?: boolean; draftEdit?: Data } = {},
): Promise<Id<"entries">> {
  const slug = typeof en.slug === "string" ? en.slug : undefined;
  const existing = await client.query(api.entries.list, {
    environmentId,
    modelApiId,
    stage: "DRAFT",
    locale: "en",
    paginationOpts: { numItems: 1, cursor: null },
    ...(slug ? { where: { field: "slug", op: "eq" as const, value: slug } } : {}),
  });
  const found = existing.page[0];
  if (found && (slug || modelApiId === "SiteSettings")) return found.id;

  const entryId = await client.mutation(api.entries.create, {
    environmentId,
    modelApiId,
    locale: "en",
    data: en,
  });
  if (options.de)
    await client.mutation(api.entries.update, { entryId, locale: "de", data: options.de });
  if (options.publish) await client.mutation(api.entries.publish, { entryId });
  if (options.draftEdit) {
    await client.mutation(api.entries.update, { entryId, locale: "en", data: options.draftEdit });
  }
  console.log(`  ${modelApiId}: ${String(en.name ?? en.title ?? en.siteName ?? entryId)}`);
  return entryId;
}

console.log("Entries:");
const ada = await entry(
  "Author",
  {
    name: "Ada Lovelace",
    slug: "ada-lovelace",
    email: "ada@example.com",
    website: "https://en.wikipedia.org/wiki/Ada_Lovelace",
    bio: "Mathematician and writer, known for her work on Charles Babbage's **Analytical Engine**.",
    avatarColor: "#7c3aed",
    hometown: { lat: 51.5072, lng: -0.1276 },
    joinedOn: "2024-03-08",
  },
  {
    de: {
      bio: "Mathematikerin und Autorin, bekannt für ihre Arbeit an der **Analytical Engine**.",
    },
    publish: true,
  },
);
const grace = await entry(
  "Author",
  {
    name: "Grace Hopper",
    slug: "grace-hopper",
    email: "grace@example.com",
    bio: "Computer scientist and rear admiral; pioneer of compilers and **COBOL**.",
    avatarColor: "#0ea5e9",
    hometown: { lat: 40.7128, lng: -74.006 },
    joinedOn: "2024-12-09",
  },
  { publish: true },
);
const alan = await entry(
  "Author",
  {
    name: "Alan Turing",
    slug: "alan-turing",
    website: "https://www.turing.org.uk",
    bio: "Mathematician and logician; a founder of theoretical computer science.",
    avatarColor: "#16a34a",
    hometown: { lat: 52.2053, lng: 0.1218 },
    joinedOn: "2025-06-23",
  },
  { publish: false },
);

// Component fields can't be localized: an entry's SEO and page blocks are shared by its locales.
const seoOf = (metaTitle: string, metaDescription: string) =>
  component("Seo", { metaTitle, metaDescription, noIndex: false });
const launch = await entry(
  "Post",
  {
    title: "Tessera 1.0 is here",
    slug: "tessera-1-0-is-here",
    category: "Releases",
    excerpt: "Schema changesets, live content and a GraphQL API — all open source.",
    body: doc(
      ["What's new"],
      "Tessera models content as data, so schema changes apply in seconds without a deploy.",
      "Every change is a changeset you can review before it reaches your content.",
    ),
    readingMinutes: 4,
    rating: 4.8,
    featured: true,
    publishedOn: "2026-12-01",
    difficulty: "Beginner",
    platforms: ["Web", "Desktop"],
    tags: ["release", "open-source"],
    seo: seoOf("Tessera 1.0 is here", "Everything in the first release of Tessera."),
    metadata: { campaign: "launch", priority: 1, channels: ["blog", "newsletter"] },
    author: ada,
  },
  {
    de: {
      title: "Tessera 1.0 ist da",
      excerpt: "Schema-Changesets, Live-Inhalte und eine GraphQL-API — alles Open Source.",
      body: doc(["Was ist neu"], "Tessera speichert Modelle als Daten, Änderungen gelten sofort."),
    },
    publish: true,
  },
);
const filtering = await entry(
  "Post",
  {
    title: "Filtering content with GraphQL",
    slug: "filtering-content-with-graphql",
    category: "Guides",
    excerpt: "Use where, orderBy and locale fallbacks to query exactly what you need.",
    body: doc(
      ["Filterable fields"],
      "Mark a field as filterable in the schema, then filter on it with operators like _in and _gt.",
      ["Locales"],
      "Pass locales: [de, en] to read German with an English fallback.",
    ),
    readingMinutes: 9,
    rating: 4.5,
    featured: false,
    publishedOn: "2026-12-03",
    difficulty: "Intermediate",
    platforms: ["Web"],
    tags: ["graphql", "api", "how-to"],
    seo: seoOf("Filtering content with GraphQL", "Where, orderBy and locales in Tessera."),
    author: grace,
    relatedPosts: [launch],
  },
  { publish: true },
);
await entry(
  "Post",
  {
    title: "Designing a schema for a multi-brand site",
    slug: "designing-a-multi-brand-schema",
    category: "Guides",
    excerpt: "Components, references and enumerations working together.",
    body: doc("Start with components for repeated structures, then add references between models."),
    readingMinutes: 14,
    rating: 4.9,
    featured: true,
    publishedOn: "2026-12-04",
    embargoUntil: "2026-12-10T09:00:00.000Z",
    difficulty: "Advanced",
    platforms: ["Web", "iOS", "Android"],
    tags: ["modeling", "architecture"],
    metadata: { brands: ["acme", "globex"], reviewedBy: "editorial" },
    author: alan,
    relatedPosts: [filtering, launch],
  },
  {
    publish: true,
    // Edited after publishing: the draft is ahead of the published version.
    draftEdit: { excerpt: "Components, references and enumerations — and how they fit together." },
  },
);
await entry(
  "Post",
  {
    title: "Roadmap: what's next after 1.0",
    slug: "roadmap-after-1-0",
    category: "News",
    excerpt: "Rich text editing, assets and a REST API are on the way.",
    body: doc("This post is still a draft and isn't published yet."),
    readingMinutes: 3,
    featured: false,
    difficulty: "Beginner",
    tags: ["roadmap"],
    author: ada,
  },
  { de: { title: "Roadmap: was nach 1.0 kommt" } },
);
await entry(
  "Post",
  {
    title: "Mobile previews with draft tokens",
    slug: "mobile-previews-with-draft-tokens",
    category: "Guides",
    excerpt: "Read drafts from your app with a preview token.",
    readingMinutes: 6,
    rating: 3.9,
    featured: false,
    publishedOn: "2026-11-20",
    difficulty: "Intermediate",
    platforms: ["iOS", "Android"],
    tags: ["preview", "mobile", "api"],
    author: grace,
  },
  { publish: true },
);

const home = await entry(
  "Page",
  {
    title: "Home",
    slug: "home",
    showInNavigation: true,
    navigationOrder: 1,
    blocks: [
      component("Hero", {
        heading: "Content, modeled your way",
        subheading: "An open-source headless CMS with live content and reviewable schema changes.",
        backgroundColor: "#1e293b",
        cta: component("CallToAction", {
          label: "Get started",
          url: "https://example.com/start",
          style: "Primary",
        }),
      }),
      component("Quote", {
        text: "The best way to predict the future is to invent it.",
        attribution: "Alan Kay",
      }),
      component("Gallery", {
        imageUrls: [
          "https://images.example.com/studio.png",
          "https://images.example.com/schema.png",
          "https://images.example.com/api.png",
        ],
        caption: "The Studio, the schema builder and the API",
      }),
      component("CallToAction", {
        label: "Read the docs",
        url: "https://example.com/docs",
        style: "Secondary",
      }),
    ],
    seo: component("Seo", {
      metaTitle: "Tessera — headless CMS",
      metaDescription: "Open-source, MIT licensed.",
      noIndex: false,
    }),
    featured: [launch, filtering, ada],
  },
  {
    de: {
      title: "Startseite",
    },
    publish: true,
  },
);
await entry(
  "Page",
  {
    title: "About",
    slug: "about",
    showInNavigation: true,
    navigationOrder: 2,
    parent: home,
    blocks: [
      component("Quote", {
        text: "Software is a great combination of artistry and engineering.",
        attribution: "Bill Gates",
      }),
    ],
  },
  { de: { title: "Über uns" }, publish: true },
);
await entry(
  "Page",
  {
    title: "Pricing",
    slug: "pricing",
    showInNavigation: false,
    navigationOrder: 3,
    parent: home,
    seo: component("Seo", {
      metaTitle: "Pricing",
      metaDescription: "Free forever.",
      noIndex: true,
    }),
  },
  { publish: false },
);

await entry(
  "Event",
  {
    name: "Tessera launch livestream",
    slug: "launch-livestream",
    startsAt: "2026-12-15T17:00:00.000Z",
    endsAt: "2026-12-15T18:30:00.000Z",
    online: true,
    capacity: 5000,
    ticketPrice: 0,
    registrationUrl: "https://example.com/live",
    speakers: [ada, grace],
    platforms: ["Web"],
  },
  { de: { name: "Tessera Launch-Livestream" }, publish: true },
);
await entry(
  "Event",
  {
    name: "Headless CMS meetup Berlin",
    slug: "meetup-berlin",
    startsAt: "2027-02-04T18:00:00.000Z",
    endsAt: "2027-02-04T21:00:00.000Z",
    venue: { lat: 52.52, lng: 13.405 },
    online: false,
    capacity: 80,
    ticketPrice: 12.5,
    speakers: [alan],
  },
  { de: { name: "Headless-CMS-Meetup Berlin" }, publish: true },
);
await entry(
  "Event",
  {
    name: "Schema design workshop",
    slug: "schema-design-workshop",
    startsAt: "2026-10-01T09:00:00.000Z",
    endsAt: "2026-10-01T16:00:00.000Z",
    venue: { lat: 51.5072, lng: -0.1276 },
    online: false,
    capacity: 24,
    ticketPrice: 249,
    speakers: [grace, alan],
    platforms: ["Desktop"],
  },
  { publish: true },
);

await entry(
  "SiteSettings",
  {
    siteName: "Tessera Demo",
    tagline: "Every field type, in one place",
    primaryColor: "#4f46e5",
    logoUrl: "https://images.example.com/logo.svg",
    contactEmail: "hello@example.com",
    socialLinks: ["https://github.com/example/tessera", "https://mastodon.social/@tessera"],
    office: { lat: 48.8566, lng: 2.3522 },
    footerCta: component("CallToAction", {
      label: "Star us on GitHub",
      url: "https://github.com/example/tessera",
      style: "Link",
    }),
    maintenanceMode: false,
    launchedAt: "2026-12-01T12:00:00.000Z",
    analytics: { provider: "plausible", domain: "demo.example.com", trackOutbound: true },
  },
  { de: { tagline: "Jeder Feldtyp an einem Ort" }, publish: true },
);

// ── Assets ───────────────────────────────────────────────────────────────────────────────────
type Rgb = [number, number, number];

/** A PNG of a diagonal gradient, so the demo has cover images without downloading any. */
function gradientPng(width: number, height: number, from: Rgb, to: Rgb): Uint8Array<ArrayBuffer> {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    for (let x = 0; x < width; x++) {
      const t = (x / width + y / height) / 2;
      const mix = (a: number, b: number) => Math.round(a + (b - a) * t);
      rows.set([mix(from[0], to[0]), mix(from[1], to[1]), mix(from[2], to[2])], row + 1 + x * 3);
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const file = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return new Uint8Array(file);
}

const hex = (color: Rgb) => `#${color.map((c) => c.toString(16).padStart(2, "0")).join("")}`;

/** Post covers. The post whose draft is meant to be ahead of what's published isn't republished. */
const covers: [slug: string, from: Rgb, to: Rgb][] = [
  ["tessera-1-0-is-here", [79, 70, 229], [236, 72, 153]],
  ["filtering-content-with-graphql", [14, 165, 233], [16, 185, 129]],
  ["designing-a-multi-brand-schema", [245, 158, 11], [239, 68, 68]],
  ["roadmap-after-1-0", [100, 116, 139], [30, 41, 59]],
  ["mobile-previews-with-draft-tokens", [168, 85, 247], [59, 130, 246]],
];
const keepDraftAhead = new Set(["designing-a-multi-brand-schema"]);
for (const [slug, from, to] of covers) {
  const [post] = (
    await client.query(api.entries.list, {
      environmentId,
      modelApiId: "Post",
      stage: "DRAFT",
      locale: "en",
      paginationOpts: { numItems: 1, cursor: null },
      where: { field: "slug", op: "eq", value: slug },
    })
  ).page;
  if (!post || post.data.coverImage) continue;
  const uploadUrl = await client.mutation(api.assets.generateUploadUrl, { environmentId });
  const upload = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": "image/png" },
    body: gradientPng(1200, 630, from, to),
  });
  const { storageId } = (await upload.json()) as { storageId: Id<"_storage"> };
  const { assetId } = await client.mutation(api.assets.create, {
    environmentId,
    storageId,
    fileName: `${slug}-cover.png`,
    dominantColor: hex([
      Math.round((from[0] + to[0]) / 2),
      Math.round((from[1] + to[1]) / 2),
      Math.round((from[2] + to[2]) / 2),
    ]),
  });
  await client.mutation(api.assets.update, {
    assetId,
    locale: "en",
    alt: `Cover of “${String(post.data.title)}”: a color gradient`,
    focalPoint: { x: 0.5, y: 0.4 },
  });
  await client.mutation(api.entries.update, {
    entryId: post.id,
    locale: "en",
    data: { coverImage: assetId },
  });
  if (post.documentInStages.includes("PUBLISHED") && !keepDraftAhead.has(slug)) {
    await client.mutation(api.entries.publish, { entryId: post.id });
  }
  console.log(`  Cover for ${slug}`);
}

// Preview URLs pointing at examples/starter; STARTER_URL overrides where it runs.
const starterUrl = (process.env.STARTER_URL ?? "http://localhost:3001").replace(/\/$/, "");
const previewPaths: Record<string, string> = {
  Post: "/blog/{slug}",
  Page: "/{slug}",
  Event: "/events",
  SiteSettings: "/",
};
const { snapshot: finalSnapshot } = await client.query(api.models.getSnapshot, { environmentId });
const existingUrls = await client.query(api.previews.listUrls, { environmentId });
for (const [modelApiId, path] of Object.entries(previewPaths)) {
  const model = finalSnapshot.models.find((candidate) => candidate.apiId === modelApiId);
  if (!model || existingUrls.some((url) => url.modelId === model.id)) continue;
  await client.mutation(api.previews.createUrl, {
    environmentId,
    modelId: model.id,
    name: "Starter site",
    template: `${starterUrl}${path}?locale={locale}&preview={token}`,
  });
  console.log(`Added a preview URL for ${modelApiId}`);
}

console.log("Done.");
