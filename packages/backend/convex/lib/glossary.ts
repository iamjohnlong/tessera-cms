import { type Infer, v } from "convex/values";

/**
 * An environment's translation glossary: terms with their approved translation per locale, and
 * terms that stay as written in every language. The voice translation writes in is the brand
 * kit's (lib/brandKit.ts).
 */
export const glossaryTermV = v.object({
  term: v.string(),
  /** The approved translation by locale code; locales without one leave it to the model. */
  translations: v.record(v.string(), v.string()),
});

export const glossaryV = v.object({
  terms: v.array(glossaryTermV),
  /** Product names and other terms kept as written in every locale. */
  doNotTranslate: v.array(v.string()),
});

export type Glossary = Infer<typeof glossaryV>;

export const EMPTY_GLOSSARY: Glossary = { terms: [], doNotTranslate: [] };
