import type { Infer } from "convex/values";
import { v } from "convex/values";
import { remoteSourceSettingsV } from "./remoteSchema";

/**
 * Commerce presets (FED-02, docs/REMOTE-CONTENT.md): ready-made source settings for Shopify's
 * Storefront API, commercetools and Stripe. A preset is configuration only: creating a source
 * from it fills its URL, headers, OAuth settings, SDL, top-level fields and external reference
 * types from the person's inputs; everything stays editable afterwards.
 */

const settingsV = v.object(remoteSourceSettingsV);
type Settings = Infer<typeof settingsV>;

export interface PresetInput {
  name: string;
  label: string;
  placeholder: string;
  /** Stored as a sealed secret of the same name instead of filled into the settings. */
  secret: boolean;
}

export interface RemotePreset {
  id: string;
  name: string;
  description: string;
  inputs: PresetInput[];
  /** Settings whose strings may hold `{{inputs.<name>}}`, filled in at creation. */
  settings: Settings;
}

const SHOPIFY_PRODUCT_FIELDS = `id handle title description vendor productType tags onlineStoreUrl
      featuredImage { url altText width height }
      priceRange { minVariantPrice { amount currencyCode } maxVariantPrice { amount currencyCode } }`;

const COMMERCETOOLS_PRODUCT_FIELDS = `id key name(locale: $locale) slug(locale: $locale)
      description(locale: $locale)
      masterVariant { sku images { url label } prices { value { centAmount currencyCode } } }`;

const defaults = {
  debug: false,
  timeoutMs: 8000,
  cacheTtlSeconds: 300,
  staleIfErrorSeconds: 86_400,
  rateLimitPerMinute: 120,
};

export const REMOTE_PRESETS: RemotePreset[] = [
  {
    id: "shopify",
    name: "Shopify",
    description: "Products and collections from the Storefront API (GraphQL).",
    inputs: [
      {
        name: "storeDomain",
        label: "Store domain",
        placeholder: "your-store.myshopify.com",
        secret: false,
      },
      {
        name: "storefrontToken",
        label: "Storefront access token",
        placeholder: "Public Storefront API token",
        secret: true,
      },
    ],
    settings: {
      name: "Shopify",
      kind: "graphql",
      url: "https://{{inputs.storeDomain}}/api/2026-10/graphql.json",
      headers: [
        { name: "X-Shopify-Storefront-Access-Token", value: "{{secrets.storefrontToken}}" },
      ],
      typePrefix: "Shopify",
      sdl: `type Product {
  id: ID
  handle: String
  title: String
  description: String
  vendor: String
  productType: String
  tags: [String]
  onlineStoreUrl: String
  featuredImage: Image
  priceRange: ProductPriceRange
}

type Image {
  url: String
  altText: String
  width: Int
  height: Int
}

type ProductPriceRange {
  minVariantPrice: Money
  maxVariantPrice: Money
}

type Money {
  amount: String
  currencyCode: String
}
`,
      rootFields: [
        {
          name: "shopifyProducts",
          description: "The store's products, newest first.",
          args: [{ name: "first", type: "Int", required: true }],
          returnType: "Product",
          list: true,
          request: {
            query: `query Products($first: Int!) {
  products(first: $first, sortKey: CREATED_AT, reverse: true) {
    nodes { ${SHOPIFY_PRODUCT_FIELDS} }
  }
}`,
            variables: '{ "first": "{{args.first}}" }',
            resultPath: "products.nodes",
          },
        },
        {
          name: "shopifyProduct",
          description: "One product by its handle.",
          args: [{ name: "handle", type: "String", required: true }],
          returnType: "Product",
          list: false,
          request: {
            query: `query Product($handle: String!) {
  product(handle: $handle) { ${SHOPIFY_PRODUCT_FIELDS} }
}`,
            variables: '{ "handle": "{{args.handle}}" }',
            resultPath: "product",
          },
        },
      ],
      externalTypes: [
        {
          type: "Product",
          search: {
            query: `query Search($query: String!) {
  products(first: 10, query: $query) { nodes { ${SHOPIFY_PRODUCT_FIELDS} } }
}`,
            variables: '{ "query": "{{query}}" }',
            resultPath: "products.nodes",
          },
          lookup: {
            query: `query Lookup($id: ID!) {
  product(id: $id) { ${SHOPIFY_PRODUCT_FIELDS} }
}`,
            variables: '{ "id": "{{id}}" }',
            resultPath: "product",
          },
          idPath: "id",
          titlePath: "title",
          imagePath: "featuredImage.url",
        },
      ],
      ...defaults,
    },
  },
  {
    id: "commercetools",
    name: "commercetools",
    description:
      "Product projections from the GraphQL API, with an OAuth client-credentials token.",
    inputs: [
      {
        name: "region",
        label: "Region",
        placeholder: "europe-west1.gcp",
        secret: false,
      },
      { name: "projectKey", label: "Project key", placeholder: "my-project", secret: false },
      { name: "clientId", label: "Client id", placeholder: "API client id", secret: false },
      {
        name: "clientSecret",
        label: "Client secret",
        placeholder: "API client secret",
        secret: true,
      },
    ],
    settings: {
      name: "commercetools",
      kind: "graphql",
      url: "https://api.{{inputs.region}}.commercetools.com/{{inputs.projectKey}}/graphql",
      headers: [],
      auth: {
        kind: "clientCredentials",
        tokenUrl: "https://auth.{{inputs.region}}.commercetools.com/oauth/token",
        clientId: "{{inputs.clientId}}",
        clientSecret: "clientSecret",
        scope: "view_products:{{inputs.projectKey}}",
      },
      typePrefix: "Commercetools",
      sdl: `type ProductProjection {
  id: String
  key: String
  name: String
  slug: String
  description: String
  masterVariant: ProductVariant
}

type ProductVariant {
  sku: String
  images: [Image]
  prices: [Price]
}

type Image {
  url: String
  label: String
}

type Price {
  value: Money
}

type Money {
  centAmount: Int
  currencyCode: String
}
`,
      rootFields: [
        {
          name: "commercetoolsProducts",
          description: "Products matching a full-text search, in the requested locale.",
          args: [
            { name: "text", type: "String", required: true },
            { name: "limit", type: "Int", required: true },
          ],
          returnType: "ProductProjection",
          list: true,
          request: {
            query: `query Products($text: String!, $limit: Int!, $locale: Locale!) {
  productProjectionSearch(text: $text, locale: $locale, limit: $limit) {
    results { ${COMMERCETOOLS_PRODUCT_FIELDS} }
  }
}`,
            variables:
              '{ "text": "{{args.text}}", "limit": "{{args.limit}}", "locale": "{{locale}}" }',
            resultPath: "productProjectionSearch.results",
          },
        },
      ],
      externalTypes: [
        {
          type: "ProductProjection",
          search: {
            query: `query Search($text: String!, $locale: Locale!) {
  productProjectionSearch(text: $text, locale: $locale, limit: 10) {
    results { ${COMMERCETOOLS_PRODUCT_FIELDS} }
  }
}`,
            variables: '{ "text": "{{query}}", "locale": "{{locale}}" }',
            resultPath: "productProjectionSearch.results",
          },
          lookup: {
            query: `query Lookup($filter: String!, $locale: Locale!) {
  productProjectionSearch(filters: [{ string: $filter }], limit: 1) {
    results { ${COMMERCETOOLS_PRODUCT_FIELDS} }
  }
}`,
            variables: '{ "filter": "id:\\"{{id}}\\"", "locale": "{{locale}}" }',
            resultPath: "productProjectionSearch.results.0",
          },
          idPath: "id",
          titlePath: "name",
          imagePath: "masterVariant.images.0.url",
        },
      ],
      ...defaults,
    },
  },
  {
    id: "stripe",
    name: "Stripe",
    description: "Products and prices from the Stripe REST API.",
    inputs: [
      {
        name: "secretKey",
        label: "Secret key",
        placeholder: "sk_live_… (a restricted read-only key is best)",
        secret: true,
      },
    ],
    settings: {
      name: "Stripe",
      kind: "rest",
      url: "https://api.stripe.com/v1",
      headers: [{ name: "Authorization", value: "Bearer {{secrets.secretKey}}" }],
      typePrefix: "Stripe",
      sdl: `type Product {
  id: ID
  name: String
  description: String
  active: Boolean
  images: [String]
  default_price: String
  url: String
}

type Price {
  id: ID
  product: String
  unit_amount: Int
  currency: String
  type: String
  active: Boolean
}
`,
      rootFields: [
        {
          name: "stripeProducts",
          description: "Active products, newest first.",
          args: [{ name: "limit", type: "Int", required: true }],
          returnType: "Product",
          list: true,
          request: {
            method: "GET",
            path: "products?active=true&limit={{args.limit}}",
            resultPath: "data",
          },
        },
        {
          name: "stripePrices",
          description: "The prices of a product.",
          args: [{ name: "product", type: "String", required: true }],
          returnType: "Price",
          list: true,
          request: {
            method: "GET",
            path: "prices?product={{args.product}}",
            resultPath: "data",
          },
        },
      ],
      externalTypes: [
        {
          type: "Product",
          search: {
            method: "GET",
            path: "products/search?limit=10&query=name~%22{{query}}%22",
            resultPath: "data",
          },
          lookup: { method: "GET", path: "products/{{id}}" },
          idPath: "id",
          titlePath: "name",
          imagePath: "images.0",
        },
      ],
      ...defaults,
    },
  },
];
