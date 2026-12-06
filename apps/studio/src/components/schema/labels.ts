import type { FieldType, ModelKind } from "@tessera/core";

export const KIND_LABELS: Record<ModelKind, string> = {
  model: "Model",
  singleton: "Singleton",
  component: "Component",
};

export const TYPE_LABELS: Record<FieldType, string> = {
  string: "Single-line text",
  text: "Multi-line text",
  markdown: "Markdown",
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
};
