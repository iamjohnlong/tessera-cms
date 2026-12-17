import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EMPTY_SNAPSHOT, resolveConfig, type SchemaConfig } from "@tessera-cms/core";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import { generateTypes, runTypegen } from "./typegen";
import { extractDocuments } from "./typegenDocuments";
import { DEFAULT_SCALARS } from "./typegenOperations";

const folders: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true })));
});

async function folder(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "tessera-typegen-"));
  folders.push(path);
  return path;
}

/** Type-checks `files` (name → source) strictly; returns the errors, as `file:line: message`. */
async function compile(files: Record<string, string>): Promise<string[]> {
  const root = await folder();
  const paths = await Promise.all(
    Object.entries(files).map(async ([name, source]) => {
      await writeFile(join(root, name), source);
      return join(root, name);
    }),
  );
  const program = ts.createProgram(paths, {
    strict: true,
    noUncheckedIndexedAccess: true,
    noUnusedParameters: true,
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ["lib.es2023.d.ts"],
    types: [],
    skipLibCheck: true,
    noEmit: true,
  });
  return ts.getPreEmitDiagnostics(program).map((diagnostic) => {
    const where =
      diagnostic.file && diagnostic.start !== undefined
        ? `${diagnostic.file.fileName.slice(root.length + 1)}:${diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start).line + 1}: `
        : "";
    return `${where}${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`;
  });
}

/** Compile-time assertions, for the snippets checked against generated files. */
const ASSERT = `type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
export function expectType<T extends true>(): T | undefined { return undefined; }
`;

const blog: SchemaConfig = {
  enumerations: [{ apiId: "Category", values: ["News", "Guides"] }],
  models: [
    {
      apiId: "Author",
      fields: [
        { apiId: "name", type: "string", required: true },
        { apiId: "posts", type: "reference", list: true, models: ["Post"] },
      ],
    },
    {
      apiId: "Post",
      description: "A blog post.",
      fields: [
        {
          apiId: "title",
          type: "string",
          required: true,
          localized: true,
          description: "Shown in lists",
        },
        { apiId: "category", type: "enum", enumeration: "Category" },
        { apiId: "body", type: "richText", localized: true },
        { apiId: "author", type: "reference", models: ["Author"] },
        { apiId: "cover", type: "asset" },
        { apiId: "venue", type: "location" },
        { apiId: "tags", type: "string", list: true },
        { apiId: "seo", type: "component", components: ["Seo"] },
      ],
    },
    { apiId: "Seo", kind: "component", fields: [{ apiId: "metaTitle", type: "string" }] },
    {
      apiId: "Hero",
      kind: "component",
      fields: [
        { apiId: "heading", type: "string", localized: true },
        { apiId: "post", type: "reference", models: ["Post"] },
      ],
    },
    { apiId: "Quote", kind: "component", fields: [{ apiId: "text", type: "text" }] },
    {
      apiId: "Page",
      fields: [
        { apiId: "title", type: "string" },
        { apiId: "blocks", type: "component", list: true, components: ["Hero", "Quote"] },
      ],
    },
    {
      apiId: "SiteSettings",
      kind: "singleton",
      fields: [{ apiId: "siteName", type: "string" }],
    },
  ],
};

describe("content types", () => {
  it("types models, components, block lists, enums, references and localized fields", async () => {
    const snapshot = resolveConfig(blog, EMPTY_SNAPSHOT);
    const { code } = generateTypes({
      from: "tessera.config.ts",
      snapshot,
      documents: [],
      scalars: DEFAULT_SCALARS,
    });
    expect(code).toContain('export type Category = "News" | "Guides";');
    expect(code).toContain("export interface Post<D extends PopulateDepth = 0>");
    expect(code).toContain('extends RestEntry<"Post", PostFields<D>>');
    expect(code).toContain('  component: "Hero";\n  data: HeroData<D>;');
    expect(code).toContain("  blocks: (Hero<D> | Quote)[] | null;");
    expect(code).toContain(
      "   * Shown in lists\n   *\n   * Required to publish. Localized: read in the requested locale chain.\n   */\n  title: string | null;",
    );
    expect(code).toContain("  siteSettings: [SiteSettings, SiteSettings, SiteSettings];");
    const errors = await compile({
      "content.gen.ts": code,
      "use.ts": `${ASSERT}
import type { Author, ContentModels, Hero, LatLng, Page, Post, Quote, RestAsset, RestCollections, RichTextDocument, SiteSettings } from "./content.gen";
expectType<Equal<Post["fields"]["author"], string | null>>();
expectType<Equal<Post<1>["fields"]["author"], string | Author<0> | null>>();
expectType<Equal<Author<1>["fields"]["posts"], (string | Post<0>)[] | null>>();
expectType<Equal<Post["fields"]["cover"], string | null>>();
expectType<Equal<Post<2>["fields"]["cover"], RestAsset | null>>();
expectType<Equal<Post["fields"]["category"], "News" | "Guides" | null>>();
expectType<Equal<Post["fields"]["body"], RichTextDocument | null>>();
expectType<Equal<Post["fields"]["venue"], LatLng | null>>();
expectType<Equal<Post["fields"]["seo"], { id: string; component: "Seo"; data: { metaTitle: string | null } } | null>>();
expectType<Equal<Page["fields"]["blocks"], (Hero | Quote)[] | null>>();
expectType<Equal<SiteSettings["model"], "SiteSettings">>();
expectType<Equal<RestCollections["posts"][1], Post<1>>>();
expectType<Equal<ContentModels["Page"], Page>>();
declare const block: Hero | Quote;
if (block.component === "Hero") expectType<Equal<typeof block.data.heading, string | null>>();
`,
    });
    expect(errors).toEqual([]);
  });
});

/** A Content API schema with what operations meet: unions, enums, inputs, rich text. */
const SDL = `scalar DateTime
scalar Json
enum Locale { en de }
enum ButtonStyle { Primary Secondary }
type RichText { json: Json! html: String! }
type PostBodyRichText { json: Json! references: [Author!]! }
type Cta { id: ID! label: String style: ButtonStyle }
type Hero { id: ID! heading: String cta: Cta }
type Quote { id: ID! text: String }
union PageBlocksUnion = Hero | Quote
type Author { id: ID! name: String }
"""A blog post."""
type Post {
  id: ID!
  """Shown in lists"""
  title: String
  body: PostBodyRichText
  author: Author
  tags: [String!]
  publishedAt: DateTime
  metadata: Json
}
type Page { id: ID! title: String blocks: [PageBlocksUnion!] }
input PostWhereInput { title_starts_with: String locale: Locale AND: [PostWhereInput!] }
type Query {
  post(slug: String!, locales: [Locale!]): Post
  posts(where: PostWhereInput, first: Int): [Post!]!
  page(slug: String!): Page
}`;

/** Code using operations; the file is both a document source and checked against the result. */
const QUERIES = `import { graphql, PostsDocument, type BylineFragment, type PageQuery, type PostQuery, type PostQueryVariables, type PostsQueryVariables, type RichTextDocument } from "./tessera.gen";
import { expectType } from "./assert";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

export const POST = graphql(\`query Post($slug: String!, $locales: [Locale!], $withBody: Boolean!) {
  post(slug: $slug, locales: $locales) {
    id
    headline: title
    ...Byline
    body @include(if: $withBody) { json references { id } }
  }
}\`);
export const BYLINE = graphql(\`fragment Byline on Post { author { name } publishedAt }\`);
export const PAGE = graphql(\`query Page { page(slug: "home") { blocks { __typename ... on Hero { heading cta { style } } ... on Quote { text } } } }\`);
// A tagged template is typed through its Document export.
export const POSTS = gql\`query Posts($where: PostWhereInput) { posts(where: $where, first: 3) { id tags } }\`;
declare function gql(strings: TemplateStringsArray): string;

type ResultOf<T> = T extends { __apiType?: (variables: never) => infer R } ? R : never;
expectType<Equal<ResultOf<typeof POST>, PostQuery>>();
expectType<Equal<PostQuery, {
  post: {
    id: string;
    headline: string | null;
    author: { name: string | null } | null;
    publishedAt: string | null;
    body?: { json: RichTextDocument; references: { id: string }[] } | null;
  } | null;
}>>();
expectType<Equal<BylineFragment, { author: { name: string | null } | null; publishedAt: string | null }>>();
expectType<Equal<PostQueryVariables, { slug: string; locales?: ("en" | "de")[] | null; withBody: boolean }>>();
expectType<Equal<PostsQueryVariables, { where?: { title_starts_with?: string | null; locale?: "en" | "de" | null; AND?: NonNullable<PostsQueryVariables["where"]>[] | null } | null }>>();
expectType<Equal<NonNullable<NonNullable<PageQuery["page"]>["blocks"]>[number],
  | { __typename: "Hero"; heading: string | null; cta: { style: "Primary" | "Secondary" | null } | null }
  | { __typename: "Quote"; text: string | null }
>>();
expectType<Equal<ResultOf<typeof PostsDocument>, { posts: { id: string; tags: string[] | null }[] }>>();
// Text typegen hasn't seen isn't typed.
declare const otherText: "query Other { posts { id } }";
expectType<Equal<ResultOf<ReturnType<typeof graphql>>, unknown>>();
export const OTHER = graphql(otherText);
expectType<Equal<ResultOf<typeof OTHER>, unknown>>();
export const variables: PostQueryVariables = { slug: "hello", withBody: true };
// @ts-expect-error: slug is required
export const missing: PostQueryVariables = { withBody: true };
`;

describe("operation types", () => {
  it("types results and variables with fragments, unions, aliases, @include and nullability", async () => {
    const { sources, problems } = extractDocuments("src/queries.ts", QUERIES, ts);
    expect(problems).toEqual([]);
    expect(sources.map((source) => [source.kind, source.line])).toEqual([
      ["call", 5],
      ["call", 13],
      ["call", 14],
      ["tag", 16],
    ]);
    const { code, summary } = generateTypes({
      from: "test",
      sdl: SDL,
      documents: sources,
      scalars: DEFAULT_SCALARS,
    });
    expect(summary).toBe("3 operations, 1 fragments");
    // Fragments travel with the operations that spread them.
    expect(code).toMatch(
      /new TypedDocumentString<PostQuery, PostQueryVariables>\(".*fragment Byline on Post/,
    );
    expect(code).toContain("  /** Shown in lists */\n    headline: string | null;");
    const errors = await compile({
      "tessera.gen.ts": code,
      "queries.ts": QUERIES,
      "assert.ts": ASSERT,
    });
    expect(errors).toEqual([]);
  });

  it("maps scalars as configured", () => {
    const { sources } = extractDocuments(
      "q.graphql",
      'query Meta { post(slug: "a") { metadata publishedAt } }',
      ts,
    );
    const { code } = generateTypes({
      from: "test",
      sdl: SDL,
      documents: sources,
      scalars: { ...DEFAULT_SCALARS, Json: "JsonValue", DateTime: "Date" },
    });
    expect(code).toContain("metadata: JsonValue | null;");
    expect(code).toContain("publishedAt: Date | null;");
  });

  it("reports invalid operations and interpolations with file:line:column", () => {
    const source = `import { graphql } from "./tessera.gen";

export const BROKEN = graphql(\`query Broken {
  post(slug: "a") { id nope }
}\`);
export const DYNAMIC = graphql(\`query Dynamic { \${"posts"} { id } }\`);
`;
    const { sources, problems } = extractDocuments("src/broken.ts", source, ts);
    expect(problems).toEqual([
      expect.stringMatching(/^src\/broken\.ts:6:32: GraphQL text can't have \$\{…\}/),
    ]);
    expect(() =>
      generateTypes({ from: "test", sdl: SDL, documents: sources, scalars: DEFAULT_SCALARS }),
    ).toThrow(/src\/broken\.ts:4:24: Cannot query field "nope" on type "Post"\./);
    expect(() =>
      generateTypes({
        from: "test",
        sdl: SDL,
        documents: extractDocuments("a.graphql", "query { posts { id } }", ts).sources,
        scalars: DEFAULT_SCALARS,
      }),
    ).toThrow(/a\.graphql:1:1: Name the operation/);
    const twice = [
      ...extractDocuments("a.graphql", "query Posts { posts { id } }", ts).sources,
      ...extractDocuments("b.graphql", "\n\nquery Posts { posts { tags } }", ts).sources,
    ];
    expect(() =>
      generateTypes({ from: "test", sdl: SDL, documents: twice, scalars: DEFAULT_SCALARS }),
    ).toThrow('a.graphql:1:7: There can be only one operation named "Posts". (also b.graphql:3:7)');
  });
});

describe("tessera typegen --check", () => {
  it("passes when the file is current and fails once a document changes", async () => {
    const root = await folder();
    await mkdir(join(root, "src"));
    await writeFile(join(root, "schema.graphql"), SDL);
    await writeFile(
      join(root, "tessera.config.ts"),
      `export default { models: ${JSON.stringify(blog.models)}, enumerations: ${JSON.stringify(blog.enumerations)}, typegen: { documents: ["src/**/*.ts"], out: "src/tessera.gen.ts", schema: "schema.graphql" } };`,
    );
    const query = (fields: string) =>
      `export const Q = graphql(\`query Posts { posts { ${fields} } }\`);\ndeclare function graphql(source: string): unknown;\n`;
    await writeFile(join(root, "src/q.ts"), query("id"));
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const config = ["--config", join(root, "tessera.config.ts")];
    // No token: the config's models and the schema file.
    vi.stubEnv("TESSERA_URL", "");
    vi.stubEnv("TESSERA_TOKEN", "");

    expect(await runTypegen([...config, "--check"])).toBe(1);
    expect(error).toHaveBeenLastCalledWith(expect.stringContaining("is missing"));
    expect(await runTypegen(config)).toBe(0);
    const written = await readFile(join(root, "src/tessera.gen.ts"), "utf8");
    expect(written).toContain("export type PostsQuery = {");
    expect(written).toContain("export interface Post<D extends PopulateDepth = 0>");
    expect(await runTypegen([...config, "--check"])).toBe(0);
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining("is up to date"));

    await writeFile(join(root, "src/q.ts"), query("id title"));
    expect(await runTypegen([...config, "--check"])).toBe(1);
    expect(error).toHaveBeenLastCalledWith(expect.stringContaining("is out of date"));
    // --check writes nothing.
    expect(await readFile(join(root, "src/tessera.gen.ts"), "utf8")).toBe(written);
    vi.unstubAllEnvs();
  });
});

/** What `stage: "PUBLISHED"` meets: required fields, and the ones that stay nullable. */
const resumes: SchemaConfig = {
  models: [
    { apiId: "Company", fields: [{ apiId: "name", type: "string", required: true }] },
    {
      apiId: "Role",
      kind: "component",
      fields: [
        { apiId: "startDate", type: "date", required: true },
        { apiId: "endDate", type: "date" },
        { apiId: "summary", type: "text", required: true, localized: true },
      ],
    },
    {
      apiId: "Resume",
      variants: true,
      fields: [
        { apiId: "name", type: "string", required: true, variant: true },
        { apiId: "skills", type: "string", list: true, required: true },
        { apiId: "headline", type: "string", required: true, localized: true },
        { apiId: "open", type: "boolean" },
        { apiId: "employer", type: "reference", models: ["Company"], required: true },
        { apiId: "clients", type: "reference", list: true, models: ["Company"], required: true },
        { apiId: "photo", type: "asset", required: true },
        { apiId: "roles", type: "component", list: true, components: ["Role"], required: true },
        {
          apiId: "contact",
          type: "email",
          required: true,
          showWhen: { field: "open", op: "eq", value: true },
        },
      ],
    },
  ],
};

/** The GraphQL schema of `resumes`: every user field nullable, as the Content API serves it. */
const RESUME_SDL = `scalar Date
type Company { id: ID! name: String }
type Role { id: ID! startDate: Date endDate: Date summary: String }
type ResumeVariant { id: ID! name: String }
type Resume {
  id: ID!
  name: String
  skills: [String!]
  headline: String
  open: Boolean
  employer: Company
  clients: [Company!]
  roles: [Role!]
  contact: String
  variants: [ResumeVariant!]!
}
type Query { resume(id: ID!): Resume }`;

const RESUME_QUERY = `query Resume { resume(id: "a") {
  name skills headline open employer { name } clients { name }
  roles { startDate endDate summary } contact variants { name }
} }`;

describe("stage", () => {
  const documents = extractDocuments("resume.graphql", RESUME_QUERY, ts).sources;
  const generate = (stage: "DRAFT" | "PUBLISHED") =>
    generateTypes({
      from: "test",
      snapshot: resolveConfig(resumes, EMPTY_SNAPSHOT),
      sdl: RESUME_SDL,
      documents,
      scalars: DEFAULT_SCALARS,
      stage,
    }).code;

  it("PUBLISHED makes required fields non-null, except ones a published read can leave empty", async () => {
    const code = generate("PUBLISHED");
    expect(code).toMatch(/^\/\/ Generated by `tessera typegen` from test for PUBLISHED reads\./);
    const errors = await compile({
      "tessera.gen.ts": code,
      "use.ts": `${ASSERT}
import type { Company, Resume, ResumeQuery, Role } from "./tessera.gen";
type Fields = Resume["fields"];
expectType<Equal<Fields["name"], string>>();
expectType<Equal<Fields["skills"], string[]>>();
expectType<Equal<Fields["roles"], Role[]>>();
expectType<Equal<Fields["clients"], string[]>>();
expectType<Equal<Resume<1>["fields"]["clients"], (string | Company)[]>>();
expectType<Equal<Company["fields"]["name"], string>>();
expectType<Equal<Role["data"], { startDate: string; endDate: string | null; summary: string | null }>>();
// Localized, optional, conditional, single references and assets, and variants' values stay nullable.
expectType<Equal<Fields["headline"], string | null>>();
expectType<Equal<Fields["open"], boolean | null>>();
expectType<Equal<Fields["contact"], string | null>>();
expectType<Equal<Fields["employer"], string | null>>();
expectType<Equal<Fields["photo"], string | null>>();
expectType<Equal<NonNullable<Resume["variants"]>[number]["fields"], { name: string | null }>>();
expectType<Equal<ResumeQuery, {
  resume: {
    name: string;
    skills: string[];
    headline: string | null;
    open: boolean | null;
    employer: { name: string } | null;
    clients: { name: string }[];
    roles: { startDate: string; endDate: string | null; summary: string | null }[];
    contact: string | null;
    variants: { name: string | null }[];
  } | null;
}>>();
`,
    });
    expect(errors).toEqual([]);
  });

  it("DRAFT, the default, keeps every field nullable", async () => {
    const code = generate("DRAFT");
    expect(code).toMatch(/^\/\/ Generated by `tessera typegen` from test\. /);
    const errors = await compile({
      "tessera.gen.ts": code,
      "use.ts": `${ASSERT}
import type { Resume, ResumeQuery, Role } from "./tessera.gen";
expectType<Equal<Resume["fields"]["name"], string | null>>();
expectType<Equal<Resume["fields"]["skills"], string[] | null>>();
expectType<Equal<Role["data"]["startDate"], string | null>>();
expectType<Equal<NonNullable<ResumeQuery["resume"]>["name"], string | null>>();
expectType<Equal<NonNullable<ResumeQuery["resume"]>["clients"], { name: string | null }[] | null>>();
`,
    });
    expect(errors).toEqual([]);
  });

  it("PUBLISHED operations need the models", () => {
    expect(() =>
      generateTypes({
        from: "test",
        sdl: RESUME_SDL,
        documents,
        scalars: DEFAULT_SCALARS,
        stage: "PUBLISHED",
      }),
    ).toThrow(/--stage PUBLISHED needs the models/);
  });

  it("comes from the config or --stage, and the config's models type operations without content types", async () => {
    const root = await folder();
    await writeFile(join(root, "schema.graphql"), RESUME_SDL);
    await mkdir(join(root, "src"));
    await writeFile(join(root, "src/resume.graphql"), RESUME_QUERY);
    await writeFile(
      join(root, "tessera.config.ts"),
      `export default { models: ${JSON.stringify(resumes.models)}, typegen: { documents: ["src/*.graphql"], schema: "schema.graphql", content: false, stage: "PUBLISHED" } };`,
    );
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.stubEnv("TESSERA_URL", "");
    vi.stubEnv("TESSERA_TOKEN", "");
    const config = ["--config", join(root, "tessera.config.ts")];
    expect(await runTypegen(config)).toBe(0);
    const written = await readFile(join(root, "tessera.gen.ts"), "utf8");
    expect(written).toContain("    name: string;\n");
    expect(written).not.toContain("export interface Resume");
    expect(await runTypegen([...config, "--stage", "DRAFT"])).toBe(0);
    expect(await readFile(join(root, "tessera.gen.ts"), "utf8")).toContain(
      "    name: string | null;\n",
    );
    await expect(runTypegen([...config, "--stage", "LIVE"])).rejects.toThrow(
      'The stage is DRAFT or PUBLISHED, not "LIVE".',
    );
    vi.unstubAllEnvs();
  });
});
