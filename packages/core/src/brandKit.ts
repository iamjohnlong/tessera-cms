import { type Infer, v } from "convex/values";

/**
 * The Brand Kit (WF-06): how an environment's content should sound and read. AI features put it
 * in their instructions (`brandInstructions`), and the deterministic linter (`brandLint.ts`)
 * checks people's writing against its terms and structured checks. Per-locale overrides add
 * terms and rules for one language and can change its checks (German capitalizes nouns, so
 * sentence-case headings make no sense there).
 */

export const bannedTermV = v.object({
  term: v.string(),
  /** What to write instead; the linter offers it as a quick fix. */
  replacement: v.optional(v.string()),
  /** Why it's banned, shown with the issue. */
  reason: v.optional(v.string()),
  /** Match only this exact capitalization; by default any capitalization matches. */
  matchCase: v.optional(v.boolean()),
});

/** "Use `use`, not `avoid`". */
export const preferredTermV = v.object({
  use: v.string(),
  avoid: v.string(),
  matchCase: v.optional(v.boolean()),
});

export const OXFORD_COMMA = ["off", "always", "never"] as const;
export const SPELLING_VARIANTS = ["off", "us", "uk"] as const;

const oxfordCommaV = v.union(...OXFORD_COMMA.map((value) => v.literal(value)));
const spellingV = v.union(...SPELLING_VARIANTS.map((value) => v.literal(value)));

/** The structured checks; 0 / false / "off" turn one off. */
export const brandChecksV = v.object({
  /** The most words a sentence may have; 0 for no limit. */
  maxSentenceWords: v.number(),
  sentenceCaseHeadings: v.boolean(),
  noExclamationMarks: v.boolean(),
  oxfordComma: oxfordCommaV,
  spelling: spellingV,
});

/** A locale's additions; its checks override the base ones they set. */
export const brandLocaleV = v.object({
  locale: v.string(),
  /** Added to the voice for this locale, e.g. formality. */
  voice: v.string(),
  bannedTerms: v.array(bannedTermV),
  preferredTerms: v.array(preferredTermV),
  rules: v.array(v.string()),
  checks: v.object({
    maxSentenceWords: v.optional(v.number()),
    sentenceCaseHeadings: v.optional(v.boolean()),
    noExclamationMarks: v.optional(v.boolean()),
    oxfordComma: v.optional(oxfordCommaV),
    spelling: v.optional(spellingV),
  }),
});

export const brandKitV = v.object({
  /** Voice and tone, in the team's words. */
  voice: v.string(),
  /** Who the content is for. */
  audience: v.string(),
  dos: v.array(v.string()),
  donts: v.array(v.string()),
  bannedTerms: v.array(bannedTermV),
  preferredTerms: v.array(preferredTermV),
  /** Free-text style rules: AI follows them, and "Check with AI" reviews text against them. */
  rules: v.array(v.string()),
  checks: brandChecksV,
  /** Names that keep their capitals in sentence-case headings (product names, places). */
  properNouns: v.array(v.string()),
  locales: v.array(brandLocaleV),
  /** Refuse to publish an entry that uses a banned term. */
  blockPublishOnBannedTerms: v.boolean(),
});

export type BannedTerm = Infer<typeof bannedTermV>;
export type PreferredTerm = Infer<typeof preferredTermV>;
export type BrandChecks = Infer<typeof brandChecksV>;
export type BrandLocale = Infer<typeof brandLocaleV>;
export type BrandKit = Infer<typeof brandKitV>;

export const EMPTY_BRAND_KIT: BrandKit = {
  voice: "",
  audience: "",
  dos: [],
  donts: [],
  bannedTerms: [],
  preferredTerms: [],
  rules: [],
  checks: {
    maxSentenceWords: 0,
    sentenceCaseHeadings: false,
    noExclamationMarks: false,
    oxfordComma: "off",
    spelling: "off",
  },
  properNouns: [],
  locales: [],
  blockPublishOnBannedTerms: false,
};

/** The brand kit for one locale: the base with the locale's override applied. */
export interface ResolvedBrandKit {
  voice: string;
  audience: string;
  dos: string[];
  donts: string[];
  bannedTerms: BannedTerm[];
  preferredTerms: PreferredTerm[];
  rules: string[];
  checks: BrandChecks;
  properNouns: string[];
}

/** The override for `locale`: its own, else its language's (`en` for `en-GB`). */
export function brandLocaleFor(kit: BrandKit, locale: string): BrandLocale | undefined {
  const language = locale.split("-")[0];
  return (
    kit.locales.find((override) => override.locale === locale) ??
    kit.locales.find((override) => override.locale === language)
  );
}

/**
 * The kit as it applies to `locale`: the override's voice is added to the base voice, its terms
 * and rules are added (a term it lists replaces the base's), and its checks win.
 */
export function resolveBrandKit(kit: BrandKit, locale: string): ResolvedBrandKit {
  const override = brandLocaleFor(kit, locale);
  const base: ResolvedBrandKit = {
    voice: kit.voice,
    audience: kit.audience,
    dos: kit.dos,
    donts: kit.donts,
    bannedTerms: kit.bannedTerms,
    preferredTerms: kit.preferredTerms,
    rules: kit.rules,
    checks: kit.checks,
    properNouns: kit.properNouns,
  };
  if (!override) return base;
  const bannedKeys: Partial<Record<string, true>> = Object.fromEntries(
    override.bannedTerms.map((term) => [term.term.toLowerCase(), true]),
  );
  const preferredKeys: Partial<Record<string, true>> = Object.fromEntries(
    override.preferredTerms.map((term) => [term.avoid.toLowerCase(), true]),
  );
  const checks = { ...kit.checks };
  for (const [key, value] of Object.entries(override.checks)) {
    if (value !== undefined) Object.assign(checks, { [key]: value });
  }
  return {
    ...base,
    voice: [kit.voice, override.voice].filter((text) => text.trim()).join("\n"),
    bannedTerms: [
      ...kit.bannedTerms.filter((term) => !bannedKeys[term.term.toLowerCase()]),
      ...override.bannedTerms,
    ],
    preferredTerms: [
      ...kit.preferredTerms.filter((term) => !preferredKeys[term.avoid.toLowerCase()]),
      ...override.preferredTerms,
    ],
    rules: [...kit.rules, ...override.rules],
    checks,
  };
}

const quote = (text: string) => `"${text}"`;

/**
 * The brand kit as instructions for a model writing in `locale`; empty when the kit says
 * nothing. Every AI feature that writes content adds this to its instructions.
 */
export function brandInstructions(kit: BrandKit, locale: string): string {
  const brand = resolveBrandKit(kit, locale);
  const list = (items: string[]) =>
    items
      .filter((item) => item.trim())
      .map((item) => `- ${item.trim()}`)
      .join("\n");
  const checks = brand.checks;
  const style = [
    checks.maxSentenceWords > 0 ? `Keep sentences under ${checks.maxSentenceWords} words.` : "",
    checks.sentenceCaseHeadings
      ? `Write headings and titles in sentence case: capitalize only the first word and proper nouns${
          brand.properNouns.length > 0 ? ` (${brand.properNouns.map(quote).join(", ")})` : ""
        }.`
      : "",
    checks.noExclamationMarks ? "Don't use exclamation marks." : "",
    checks.oxfordComma === "always"
      ? "Use the Oxford comma in lists (red, white, and blue)."
      : checks.oxfordComma === "never"
        ? "Don't use the Oxford comma (red, white and blue)."
        : "",
    checks.spelling === "us"
      ? "Use US spelling (color, organize)."
      : checks.spelling === "uk"
        ? "Use UK spelling (colour, organise)."
        : "",
  ].filter(Boolean);
  const sections = [
    brand.voice.trim() ? `Voice and tone:\n${brand.voice.trim()}` : "",
    brand.audience.trim() ? `Audience: ${brand.audience.trim()}` : "",
    list(brand.dos) ? `Do:\n${list(brand.dos)}` : "",
    list(brand.donts) ? `Don't:\n${list(brand.donts)}` : "",
    brand.bannedTerms.length > 0
      ? `Never use these terms:\n${brand.bannedTerms
          .map(
            (term) =>
              `- ${quote(term.term)}${term.replacement ? `: write ${quote(term.replacement)} instead` : ""}${
                term.reason ? ` (${term.reason})` : ""
              }`,
          )
          .join("\n")}`
      : "",
    brand.preferredTerms.length > 0
      ? `Preferred terms:\n${brand.preferredTerms
          .map((term) => `- write ${quote(term.use)}, not ${quote(term.avoid)}`)
          .join("\n")}`
      : "",
    list(brand.rules) ? `Style rules:\n${list(brand.rules)}` : "",
    style.length > 0 ? `Style checks:\n${list(style)}` : "",
  ].filter(Boolean);
  return sections.length > 0 ? `Follow the brand kit.\n\n${sections.join("\n\n")}` : "";
}
