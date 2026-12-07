import { type Infer, v } from "convex/values";

/**
 * An environment's translation glossary: terms with their approved translation per locale,
 * terms that stay as written in every language, and the brand voice AI translation writes in.
 */
export const glossaryTermV = v.object({
  term: v.string(),
  /** The approved translation by locale code; locales without one leave it to the model. */
  translations: v.record(v.string(), v.string()),
});

export const glossaryV = v.object({
  voice: v.string(),
  terms: v.array(glossaryTermV),
  /** Product names and other terms kept as written in every locale. */
  doNotTranslate: v.array(v.string()),
});

export type Glossary = Infer<typeof glossaryV>;

export const EMPTY_GLOSSARY: Glossary = { voice: "", terms: [], doNotTranslate: [] };
