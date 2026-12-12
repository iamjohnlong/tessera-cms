import type { FieldDef, ModelDef, SchemaSnapshot } from "@tessera-cms/core";
import type { AgentPreset, AgentSettings } from "./agentsSchema";
import { hasTranslatableText } from "./translationParts";

/**
 * The built-in content agents (docs/AGENTS.md): what each does, and which fields of a model it
 * works on. A configuration can name the fields per model; models it names none for use the
 * fields the agent detects by name and type.
 */

export interface PresetInfo {
  name: string;
  description: string;
  /** Whether it calls the AI model (and so costs tokens). Content health only with readability on. */
  usesAi: boolean;
  /** Entries per batch: one scheduled action handles this many. */
  batchSize: number;
}

export const PRESETS: Record<AgentPreset, PresetInfo> = {
  translator: {
    name: "Translator",
    description:
      "Translates localized text fields, and the localized text inside blocks, from the default locale into the target locales, following the glossary and the brand kit.",
    usesAi: true,
    batchSize: 4,
  },
  seo: {
    name: "SEO & GEO expert",
    description:
      "Writes meta titles and descriptions (or an SEO component's fields), plus a summary or FAQ for AI search when the model has fields for them.",
    usesAi: true,
    batchSize: 5,
  },
  summarizer: {
    name: "Summarizer",
    description: "Writes excerpts and summaries from the entry's content.",
    usesAi: true,
    batchSize: 5,
  },
  tagger: {
    name: "Tagger",
    description:
      "Picks taxonomy terms, enumeration values and tags that fit the entry, from the values the field allows.",
    usesAi: true,
    batchSize: 5,
  },
  linkChecker: {
    name: "Link checker",
    description:
      "Checks every link in URL, text and rich text fields and reports broken ones; suggests the new address when a link redirects.",
    usesAi: false,
    batchSize: 10,
  },
  contentHealth: {
    name: "Content health",
    description:
      "Reports missing alt text, stale entries, empty required fields and brand kit issues (with fixes where there are), and optionally suggests readability rewrites.",
    usesAi: false,
    batchSize: 20,
  },
};

/** Text types a generative agent can write. */
const WRITABLE: Partial<Record<FieldDef["type"], true>> = {
  string: true,
  text: true,
  markdown: true,
};
/** Text types the translator writes (rich text keeps its structure). */
const TRANSLATABLE: Partial<Record<FieldDef["type"], true>> = { ...WRITABLE, richText: true };

const SUMMARY_NAME = /summary|excerpt|abstract|teaser|tldr|lede|intro|standfirst/i;
const SEO_TITLE_NAME = /(meta|seo|og).?title|^titletag$/i;
const SEO_DESCRIPTION_NAME = /(meta|seo|og).?description|^descriptiontag$/i;
const GEO_NAME = /faq|geo|aisummary|keytakeaways|takeaways|answer/i;
const SEO_COMPONENT_NAME = /seo|meta/i;
const TAG_NAME = /tags?$|keywords?/i;

/** Whether a generative agent can write the field: one plain string, text or Markdown value. */
export const writable = (field: FieldDef) =>
  Boolean(WRITABLE[field.type]) && !field.list && field.visibility !== "readOnly";

/** A component field's component, when it allows exactly one. */
export function componentOf(field: FieldDef, snapshot: SchemaSnapshot): ModelDef | undefined {
  const ids = field.config?.allowedComponentIds ?? [];
  return ids.length === 1 ? snapshot.models.find((model) => model.id === ids[0]) : undefined;
}

/** Whether a top-level field is one the preset writes or checks, detected by name and type. */
function detected(preset: AgentPreset, field: FieldDef, snapshot: SchemaSnapshot): boolean {
  switch (preset) {
    case "translator":
      // Text fields, and component fields with text that differs per locale inside.
      return (
        (field.localized && Boolean(TRANSLATABLE[field.type]) && !field.list) ||
        hasTranslatableText(field, snapshot)
      );
    case "summarizer":
      return writable(field) && SUMMARY_NAME.test(field.apiId) && !/meta|seo/i.test(field.apiId);
    case "seo": {
      if (writable(field)) {
        return (
          SEO_TITLE_NAME.test(field.apiId) ||
          SEO_DESCRIPTION_NAME.test(field.apiId) ||
          GEO_NAME.test(field.apiId)
        );
      }
      const component = field.type === "component" && !field.list && componentOf(field, snapshot);
      return Boolean(
        component &&
          (SEO_COMPONENT_NAME.test(component.apiId) || SEO_COMPONENT_NAME.test(field.apiId)) &&
          component.fields.some(writable),
      );
    }
    case "tagger":
      return (
        field.type === "taxonomy" ||
        field.type === "enum" ||
        (field.type === "string" && field.list && TAG_NAME.test(field.apiId))
      );
    case "linkChecker":
      return (
        field.type === "url" || Boolean(TRANSLATABLE[field.type]) || field.type === "component"
      );
    case "contentHealth":
      return true;
  }
}

/** Whether a configured field is one the preset can work with at all. */
export function fieldFits(preset: AgentPreset, field: FieldDef, snapshot: SchemaSnapshot): boolean {
  switch (preset) {
    case "summarizer":
      return writable(field);
    case "seo":
      return (
        writable(field) ||
        (field.type === "component" &&
          !field.list &&
          Boolean(componentOf(field, snapshot)?.fields.some(writable)))
      );
    case "tagger":
      return (
        field.type === "taxonomy" ||
        field.type === "enum" ||
        (field.type === "string" && field.list)
      );
    default:
      return detected(preset, field, snapshot);
  }
}

/** The fields of `model` the agent works on, per its configuration or by detection. */
export function agentFields(
  preset: AgentPreset,
  settings: Pick<AgentSettings, "modelIds" | "fields">,
  model: ModelDef,
  snapshot: SchemaSnapshot,
): FieldDef[] {
  if (model.kind === "component") return [];
  if (settings.modelIds.length > 0 && !settings.modelIds.includes(model.id)) return [];
  const chosen = settings.fields.filter((ref) => ref.modelId === model.id);
  if (chosen.length > 0) {
    return model.fields.filter(
      (field) =>
        chosen.some((ref) => ref.fieldId === field.id) && fieldFits(preset, field, snapshot),
    );
  }
  return model.fields.filter(
    (field) => field.visibility !== "hidden" && detected(preset, field, snapshot),
  );
}
