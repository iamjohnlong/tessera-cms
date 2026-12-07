import { type ProjectTemplate, paragraphs, SEO_COMPONENT } from "./define";

export const MARKETING_TEMPLATE: ProjectTemplate = {
  id: "marketing",
  name: "Marketing site",
  description: "Pages built from blocks (hero, features, quotes, calls to action) and navigation.",
  enumerations: [
    {
      apiId: "ButtonStyle",
      displayName: "Button style",
      values: { primary: "Primary", secondary: "Secondary", link: "Link" },
    },
    {
      apiId: "SectionTheme",
      displayName: "Section theme",
      values: { light: "Light", dark: "Dark", brand: "Brand" },
    },
  ],
  models: [
    {
      apiId: "Page",
      displayName: "Page",
      description: "A page assembled from blocks.",
      title: "title",
      fields: [
        {
          apiId: "title",
          type: "string",
          required: true,
          localized: true,
          filterable: true,
          searchable: true,
        },
        {
          apiId: "slug",
          type: "slug",
          required: true,
          unique: true,
          filterable: true,
          slugFrom: "title",
        },
        {
          apiId: "sections",
          type: "component",
          list: true,
          required: true,
          components: ["Hero", "FeatureGrid", "Quote", "TextBlock", "TeamGrid", "CtaBanner"],
          description: "The page's blocks, top to bottom.",
        },
        { apiId: "parent", type: "reference", models: ["Page"] },
        { apiId: "seo", displayName: "SEO", type: "component", components: ["Seo"] },
      ],
    },
    {
      apiId: "TeamMember",
      displayName: "Team member",
      title: "name",
      fields: [
        { apiId: "name", type: "string", required: true, filterable: true, searchable: true },
        { apiId: "role", type: "string", localized: true },
        { apiId: "photo", type: "asset", mimeTypes: ["image/*"] },
        { apiId: "bio", type: "text", localized: true },
        { apiId: "position", type: "int", filterable: true },
      ],
    },
    {
      apiId: "SiteSettings",
      pluralApiId: "SiteSettingsEntries",
      displayName: "Site settings",
      kind: "singleton",
      title: "siteName",
      fields: [
        { apiId: "siteName", type: "string", required: true },
        { apiId: "logo", type: "asset", mimeTypes: ["image/*"] },
        {
          apiId: "navigation",
          type: "component",
          list: true,
          components: ["NavLink"],
          validations: { maxItems: 8 },
        },
        { apiId: "footerText", type: "text", localized: true },
        { apiId: "defaultSeo", displayName: "Default SEO", type: "component", components: ["Seo"] },
      ],
    },
    {
      apiId: "Hero",
      pluralApiId: "Heroes",
      displayName: "Hero",
      kind: "component",
      title: "heading",
      fields: [
        { apiId: "heading", type: "string", required: true },
        { apiId: "subheading", type: "text" },
        { apiId: "image", type: "asset", mimeTypes: ["image/*"] },
        {
          apiId: "actions",
          type: "component",
          list: true,
          components: ["CallToAction"],
          validations: { maxItems: 2 },
        },
        { apiId: "theme", type: "enum", enumeration: "SectionTheme" },
      ],
    },
    {
      apiId: "FeatureGrid",
      displayName: "Feature grid",
      kind: "component",
      title: "heading",
      fields: [
        { apiId: "heading", type: "string" },
        {
          apiId: "features",
          type: "component",
          list: true,
          required: true,
          components: ["Feature"],
          validations: { maxItems: 12 },
        },
      ],
    },
    {
      apiId: "Feature",
      displayName: "Feature",
      kind: "component",
      title: "title",
      fields: [
        { apiId: "title", type: "string", required: true },
        { apiId: "description", type: "text" },
        { apiId: "icon", type: "string", description: "An icon name from your icon set." },
      ],
    },
    {
      apiId: "Quote",
      displayName: "Quote",
      kind: "component",
      title: "name",
      fields: [
        { apiId: "quote", type: "text", required: true },
        { apiId: "name", type: "string", required: true },
        { apiId: "role", type: "string" },
      ],
    },
    {
      apiId: "TextBlock",
      displayName: "Text block",
      kind: "component",
      title: "heading",
      fields: [
        { apiId: "heading", type: "string" },
        { apiId: "body", type: "richText", required: true },
      ],
    },
    {
      apiId: "TeamGrid",
      displayName: "Team grid",
      kind: "component",
      title: "heading",
      fields: [
        { apiId: "heading", type: "string" },
        { apiId: "members", type: "reference", list: true, models: ["TeamMember"] },
      ],
    },
    {
      apiId: "CtaBanner",
      displayName: "CTA banner",
      kind: "component",
      title: "heading",
      fields: [
        { apiId: "heading", type: "string", required: true },
        { apiId: "text", type: "text" },
        { apiId: "action", type: "component", required: true, components: ["CallToAction"] },
        { apiId: "theme", type: "enum", enumeration: "SectionTheme" },
      ],
    },
    {
      apiId: "CallToAction",
      displayName: "Call to action",
      kind: "component",
      title: "label",
      fields: [
        { apiId: "label", type: "string", required: true },
        { apiId: "url", displayName: "URL", type: "url", required: true },
        { apiId: "style", type: "enum", enumeration: "ButtonStyle" },
      ],
    },
    {
      apiId: "NavLink",
      displayName: "Navigation link",
      kind: "component",
      title: "label",
      fields: [
        { apiId: "label", type: "string", required: true },
        { apiId: "page", type: "reference", models: ["Page"] },
        {
          apiId: "url",
          displayName: "External URL",
          type: "url",
          description: "Used when no page is chosen.",
        },
      ],
    },
    SEO_COMPONENT,
  ],
  samples: [
    {
      key: "lin",
      model: "TeamMember",
      publish: true,
      data: { name: "Lin Park", role: "Founder", bio: "Started the company in 2024.", position: 1 },
    },
    {
      key: "sam",
      model: "TeamMember",
      publish: true,
      data: { name: "Sam Rivera", role: "Head of design", position: 2 },
    },
    {
      key: "home",
      model: "Page",
      publish: true,
      data: {
        title: "Home",
        slug: "home",
        sections: [
          {
            component: "Hero",
            data: {
              heading: "Ship content faster",
              subheading: "Everything your team needs to publish, in one place.",
              theme: "brand",
              actions: [
                {
                  component: "CallToAction",
                  data: {
                    label: "Get started",
                    url: "https://example.com/signup",
                    style: "primary",
                  },
                },
                {
                  component: "CallToAction",
                  data: {
                    label: "Book a demo",
                    url: "https://example.com/demo",
                    style: "secondary",
                  },
                },
              ],
            },
          },
          {
            component: "FeatureGrid",
            data: {
              heading: "Why teams switch",
              features: [
                {
                  component: "Feature",
                  data: { title: "Live preview", description: "See every edit as you type." },
                },
                {
                  component: "Feature",
                  data: { title: "Structured content", description: "Model once, reuse anywhere." },
                },
                {
                  component: "Feature",
                  data: { title: "Open source", description: "Self-host it, extend it, own it." },
                },
              ],
            },
          },
          {
            component: "Quote",
            data: {
              quote: "We launched our new site in a week.",
              name: "Jordan Lee",
              role: "Marketing lead",
            },
          },
          {
            component: "CtaBanner",
            data: {
              heading: "Ready to start?",
              theme: "dark",
              action: {
                component: "CallToAction",
                data: { label: "Create an account", url: "https://example.com/signup" },
              },
            },
          },
        ],
        seo: {
          component: "Seo",
          data: { metaTitle: "Ship content faster", metaDescription: "Publish in one place." },
        },
      },
    },
    {
      key: "about",
      model: "Page",
      publish: true,
      data: {
        title: "About us",
        slug: "about",
        parent: "home",
        sections: [
          {
            component: "TextBlock",
            data: {
              heading: "Our story",
              body: paragraphs("We build tools for people who publish on the web."),
            },
          },
          { component: "TeamGrid", data: { heading: "The team", members: ["lin", "sam"] } },
        ],
      },
    },
    {
      key: "settings",
      model: "SiteSettings",
      publish: true,
      data: {
        siteName: "Acme",
        navigation: [
          { component: "NavLink", data: { label: "Home", page: "home" } },
          { component: "NavLink", data: { label: "About", page: "about" } },
          { component: "NavLink", data: { label: "Blog", url: "https://example.com/blog" } },
        ],
        footerText: "© Acme. All rights reserved.",
      },
    },
  ],
};
