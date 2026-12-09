import { type ProjectTemplate, paragraphs, SEO_COMPONENT } from "./define";

export const DOCS_TEMPLATE: ProjectTemplate = {
  id: "docs",
  name: "Documentation",
  description: "Doc pages grouped into sections, with callouts, code samples and release notes.",
  enumerations: [
    {
      apiId: "Difficulty",
      displayName: "Difficulty",
      values: { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" },
    },
    {
      apiId: "CalloutTone",
      displayName: "Callout tone",
      values: { info: "Info", tip: "Tip", warning: "Warning", danger: "Danger" },
    },
  ],
  models: [
    {
      apiId: "DocPage",
      displayName: "Doc page",
      description: "One page of the documentation. Pages nest under parent pages.",
      title: "title",
      hierarchical: true,
      fields: [
        { apiId: "title", type: "string", required: true, filterable: true, searchable: true },
        {
          apiId: "slug",
          type: "slug",
          required: true,
          unique: true,
          filterable: true,
          slugFrom: "title",
        },
        { apiId: "summary", type: "text", searchable: true, validations: { maxLength: 300 } },
        { apiId: "section", type: "reference", required: true, models: ["DocSection"] },
        {
          apiId: "position",
          type: "int",
          filterable: true,
          description: "Sort order within the section.",
        },
        { apiId: "body", type: "richText", required: true, searchable: true },
        {
          apiId: "blocks",
          type: "component",
          list: true,
          components: ["Callout", "CodeSample"],
          description: "Callouts and code samples shown after the body.",
        },
        { apiId: "difficulty", type: "enum", enumeration: "Difficulty", filterable: true },
        {
          apiId: "relatedPages",
          type: "reference",
          list: true,
          models: ["DocPage"],
          validations: { maxItems: 5 },
        },
        { apiId: "seo", displayName: "SEO", type: "component", components: ["Seo"] },
      ],
    },
    {
      apiId: "DocSection",
      displayName: "Doc section",
      description: "A group of pages in the sidebar.",
      title: "title",
      fields: [
        { apiId: "title", type: "string", required: true, filterable: true, searchable: true },
        {
          apiId: "slug",
          type: "slug",
          required: true,
          unique: true,
          filterable: true,
          slugFrom: "title",
        },
        { apiId: "description", type: "text" },
        { apiId: "position", type: "int", filterable: true },
      ],
    },
    {
      apiId: "ReleaseNote",
      displayName: "Release note",
      title: "version",
      fields: [
        {
          apiId: "version",
          type: "string",
          required: true,
          unique: true,
          filterable: true,
          validations: {
            pattern: {
              regex: "^\\d+\\.\\d+\\.\\d+(-[0-9A-Za-z.]+)?$",
              message: "Use a semantic version like 1.4.0",
            },
          },
        },
        { apiId: "releasedOn", type: "date", required: true, filterable: true },
        { apiId: "highlights", type: "richText", searchable: true },
      ],
    },
    {
      apiId: "Callout",
      displayName: "Callout",
      kind: "component",
      title: "title",
      fields: [
        { apiId: "tone", type: "enum", required: true, enumeration: "CalloutTone" },
        { apiId: "title", type: "string" },
        { apiId: "body", type: "text", required: true },
      ],
    },
    {
      apiId: "CodeSample",
      displayName: "Code sample",
      kind: "component",
      title: "filename",
      fields: [
        { apiId: "language", type: "string", required: true },
        { apiId: "filename", type: "string" },
        { apiId: "code", type: "text", required: true },
      ],
    },
    SEO_COMPONENT,
  ],
  samples: [
    {
      key: "start",
      model: "DocSection",
      publish: true,
      data: { title: "Getting started", slug: "getting-started", position: 1 },
    },
    {
      key: "guides",
      model: "DocSection",
      publish: true,
      data: { title: "Guides", slug: "guides", position: 2 },
    },
    {
      key: "intro",
      model: "DocPage",
      publish: true,
      data: {
        title: "Introduction",
        slug: "introduction",
        summary: "What this product does and how the docs are organized.",
        section: "start",
        position: 1,
        body: paragraphs(
          "Welcome to the documentation. Start here, then follow the installation guide.",
        ),
        difficulty: "beginner",
        blocks: [
          {
            component: "Callout",
            data: { tone: "tip", body: "Use the search box to jump to any page." },
          },
        ],
      },
    },
    {
      key: "install",
      model: "DocPage",
      publish: true,
      data: {
        title: "Installation",
        slug: "installation",
        summary: "Install the package and run it locally.",
        section: "start",
        position: 2,
        body: paragraphs("Install the package with your package manager, then start it."),
        difficulty: "beginner",
        blocks: [
          {
            component: "CodeSample",
            data: { language: "sh", filename: "terminal", code: "pnpm add example\npnpm dev" },
          },
          {
            component: "Callout",
            data: { tone: "warning", title: "Node 22", body: "Node 22 or newer is required." },
          },
        ],
        relatedPages: ["intro"],
      },
    },
    {
      key: "first",
      model: "DocPage",
      publish: false,
      data: {
        title: "Your first project",
        slug: "your-first-project",
        section: "guides",
        position: 1,
        body: paragraphs("A walkthrough from an empty project to a published page."),
        difficulty: "intermediate",
      },
    },
    {
      key: "v1",
      model: "ReleaseNote",
      publish: true,
      data: {
        version: "1.0.0",
        releasedOn: "2026-12-01",
        highlights: paragraphs("The first stable release."),
      },
    },
  ],
};
