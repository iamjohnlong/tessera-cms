import type { FieldDef, ModelDef, SchemaSnapshot } from "../schemaTypes";

/** A field with every flag off; tests override what they need. */
export function field(
  overrides: Partial<FieldDef> & Pick<FieldDef, "id" | "apiId" | "type">,
): FieldDef {
  return {
    displayName: overrides.apiId,
    list: false,
    required: false,
    unique: false,
    localized: false,
    visibility: "readWrite",
    filterable: false,
    searchable: false,
    ...overrides,
  };
}

export const categoryEnum = {
  id: "enm_category",
  apiId: "Category",
  displayName: "Category",
  values: [
    { id: "val_news", apiId: "news", displayName: "News" },
    { id: "val_guide", apiId: "guide", displayName: "Guide" },
    { id: "val_opinion", apiId: "opinion", displayName: "Opinion" },
  ],
};

export const seoComponent: ModelDef = {
  id: "mdl_seo",
  apiId: "Seo",
  pluralApiId: "Seos",
  displayName: "SEO",
  kind: "component",
  fields: [
    field({
      id: "fld_seo_title",
      apiId: "metaTitle",
      type: "string",
      validations: { maxLength: 60 },
    }),
    field({ id: "fld_seo_desc", apiId: "metaDescription", type: "text" }),
  ],
};

export const authorModel: ModelDef = {
  id: "mdl_author",
  apiId: "Author",
  pluralApiId: "Authors",
  displayName: "Author",
  kind: "model",
  titleFieldId: "fld_author_name",
  fields: [
    field({ id: "fld_author_name", apiId: "name", type: "string", required: true }),
    field({ id: "fld_author_email", apiId: "email", type: "email" }),
  ],
};

export const postModel: ModelDef = {
  id: "mdl_post",
  apiId: "Post",
  pluralApiId: "Posts",
  displayName: "Post",
  kind: "model",
  titleFieldId: "fld_post_title",
  fields: [
    field({
      id: "fld_post_title",
      apiId: "title",
      type: "string",
      required: true,
      localized: true,
      filterable: true,
      searchable: true,
    }),
    field({
      id: "fld_post_slug",
      apiId: "slug",
      type: "slug",
      unique: true,
      filterable: true,
      validations: {
        pattern: { regex: "^[a-z0-9-]+$", message: "Lowercase letters, digits and dashes" },
      },
      config: { slugSourceFieldId: "fld_post_title" },
    }),
    field({
      id: "fld_post_body",
      apiId: "body",
      type: "richText",
      localized: true,
      searchable: true,
    }),
    field({
      id: "fld_post_category",
      apiId: "category",
      type: "enum",
      filterable: true,
      config: { enumerationId: "enm_category" },
    }),
    field({
      id: "fld_post_tags",
      apiId: "tags",
      type: "string",
      list: true,
      validations: { minItems: 1, maxItems: 3 },
    }),
    field({
      id: "fld_post_author",
      apiId: "author",
      type: "reference",
      config: { allowedModelIds: ["mdl_author"] },
    }),
    field({
      id: "fld_post_seo",
      apiId: "seo",
      type: "component",
      config: { allowedComponentIds: ["mdl_seo"] },
    }),
    field({ id: "fld_post_published", apiId: "publishedOn", type: "date", filterable: true }),
    field({ id: "fld_post_updated", apiId: "lastReviewedAt", type: "datetime" }),
    field({ id: "fld_post_rating", apiId: "rating", type: "int", validations: { min: 1, max: 5 } }),
  ],
};

export const blogSnapshot: SchemaSnapshot = {
  models: [seoComponent, authorModel, postModel],
  enumerations: [categoryEnum],
};
