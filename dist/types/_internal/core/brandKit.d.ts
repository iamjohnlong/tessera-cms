import { type Infer } from "convex/values";
/**
 * The Brand Kit (WF-06): how an environment's content should sound and read. AI features put it
 * in their instructions (`brandInstructions`), and the deterministic linter (`brandLint.ts`)
 * checks people's writing against its terms and structured checks. Per-locale overrides add
 * terms and rules for one language and can change its checks (German capitalizes nouns, so
 * sentence-case headings make no sense there).
 */
export declare const bannedTermV: import("convex/values").VObject<{
    matchCase?: boolean | undefined;
    reason?: string | undefined;
    replacement?: string | undefined;
    term: string;
}, {
    term: import("convex/values").VString<string, "required">;
    /** What to write instead; the linter offers it as a quick fix. */
    replacement: import("convex/values").VString<string | undefined, "optional">;
    /** Why it's banned, shown with the issue. */
    reason: import("convex/values").VString<string | undefined, "optional">;
    /** Match only this exact capitalization; by default any capitalization matches. */
    matchCase: import("convex/values").VBoolean<boolean | undefined, "optional">;
}, "required", "matchCase" | "reason" | "replacement" | "term">;
/** "Use `use`, not `avoid`". */
export declare const preferredTermV: import("convex/values").VObject<{
    avoid: string;
    matchCase?: boolean | undefined;
    use: string;
}, {
    use: import("convex/values").VString<string, "required">;
    avoid: import("convex/values").VString<string, "required">;
    matchCase: import("convex/values").VBoolean<boolean | undefined, "optional">;
}, "required", "avoid" | "matchCase" | "use">;
export declare const OXFORD_COMMA: readonly ["off", "always", "never"];
export declare const SPELLING_VARIANTS: readonly ["off", "us", "uk"];
/** The structured checks; 0 / false / "off" turn one off. */
export declare const brandChecksV: import("convex/values").VObject<{
    maxSentenceWords: number;
    noExclamationMarks: boolean;
    oxfordComma: "always" | "never" | "off";
    sentenceCaseHeadings: boolean;
    spelling: "off" | "uk" | "us";
}, {
    /** The most words a sentence may have; 0 for no limit. */
    maxSentenceWords: import("convex/values").VFloat64<number, "required">;
    sentenceCaseHeadings: import("convex/values").VBoolean<boolean, "required">;
    noExclamationMarks: import("convex/values").VBoolean<boolean, "required">;
    oxfordComma: import("convex/values").VUnion<"always" | "never" | "off", import("convex/values").VLiteral<"always" | "never" | "off", "required">[], "required", never>;
    spelling: import("convex/values").VUnion<"off" | "uk" | "us", import("convex/values").VLiteral<"off" | "uk" | "us", "required">[], "required", never>;
}, "required", "maxSentenceWords" | "noExclamationMarks" | "oxfordComma" | "sentenceCaseHeadings" | "spelling">;
/** A locale's additions; its checks override the base ones they set. */
export declare const brandLocaleV: import("convex/values").VObject<{
    bannedTerms: {
        matchCase?: boolean | undefined;
        reason?: string | undefined;
        replacement?: string | undefined;
        term: string;
    }[];
    checks: {
        maxSentenceWords?: number | undefined;
        noExclamationMarks?: boolean | undefined;
        oxfordComma?: "always" | "never" | "off" | undefined;
        sentenceCaseHeadings?: boolean | undefined;
        spelling?: "off" | "uk" | "us" | undefined;
    };
    locale: string;
    preferredTerms: {
        avoid: string;
        matchCase?: boolean | undefined;
        use: string;
    }[];
    rules: string[];
    voice: string;
}, {
    locale: import("convex/values").VString<string, "required">;
    /** Added to the voice for this locale, e.g. formality. */
    voice: import("convex/values").VString<string, "required">;
    bannedTerms: import("convex/values").VArray<{
        matchCase?: boolean | undefined;
        reason?: string | undefined;
        replacement?: string | undefined;
        term: string;
    }[], import("convex/values").VObject<{
        matchCase?: boolean | undefined;
        reason?: string | undefined;
        replacement?: string | undefined;
        term: string;
    }, {
        term: import("convex/values").VString<string, "required">;
        /** What to write instead; the linter offers it as a quick fix. */
        replacement: import("convex/values").VString<string | undefined, "optional">;
        /** Why it's banned, shown with the issue. */
        reason: import("convex/values").VString<string | undefined, "optional">;
        /** Match only this exact capitalization; by default any capitalization matches. */
        matchCase: import("convex/values").VBoolean<boolean | undefined, "optional">;
    }, "required", "matchCase" | "reason" | "replacement" | "term">, "required">;
    preferredTerms: import("convex/values").VArray<{
        avoid: string;
        matchCase?: boolean | undefined;
        use: string;
    }[], import("convex/values").VObject<{
        avoid: string;
        matchCase?: boolean | undefined;
        use: string;
    }, {
        use: import("convex/values").VString<string, "required">;
        avoid: import("convex/values").VString<string, "required">;
        matchCase: import("convex/values").VBoolean<boolean | undefined, "optional">;
    }, "required", "avoid" | "matchCase" | "use">, "required">;
    rules: import("convex/values").VArray<string[], import("convex/values").VString<string, "required">, "required">;
    checks: import("convex/values").VObject<{
        maxSentenceWords?: number | undefined;
        noExclamationMarks?: boolean | undefined;
        oxfordComma?: "always" | "never" | "off" | undefined;
        sentenceCaseHeadings?: boolean | undefined;
        spelling?: "off" | "uk" | "us" | undefined;
    }, {
        maxSentenceWords: import("convex/values").VFloat64<number | undefined, "optional">;
        sentenceCaseHeadings: import("convex/values").VBoolean<boolean | undefined, "optional">;
        noExclamationMarks: import("convex/values").VBoolean<boolean | undefined, "optional">;
        oxfordComma: import("convex/values").VUnion<"always" | "never" | "off" | undefined, import("convex/values").VLiteral<"always" | "never" | "off", "required">[], "optional", never>;
        spelling: import("convex/values").VUnion<"off" | "uk" | "us" | undefined, import("convex/values").VLiteral<"off" | "uk" | "us", "required">[], "optional", never>;
    }, "required", "maxSentenceWords" | "noExclamationMarks" | "oxfordComma" | "sentenceCaseHeadings" | "spelling">;
}, "required", "bannedTerms" | "checks" | "checks.maxSentenceWords" | "checks.noExclamationMarks" | "checks.oxfordComma" | "checks.sentenceCaseHeadings" | "checks.spelling" | "locale" | "preferredTerms" | "rules" | "voice">;
export declare const brandKitV: import("convex/values").VObject<{
    audience: string;
    bannedTerms: {
        matchCase?: boolean | undefined;
        reason?: string | undefined;
        replacement?: string | undefined;
        term: string;
    }[];
    blockPublishOnBannedTerms: boolean;
    checks: {
        maxSentenceWords: number;
        noExclamationMarks: boolean;
        oxfordComma: "always" | "never" | "off";
        sentenceCaseHeadings: boolean;
        spelling: "off" | "uk" | "us";
    };
    donts: string[];
    dos: string[];
    locales: {
        bannedTerms: {
            matchCase?: boolean | undefined;
            reason?: string | undefined;
            replacement?: string | undefined;
            term: string;
        }[];
        checks: {
            maxSentenceWords?: number | undefined;
            noExclamationMarks?: boolean | undefined;
            oxfordComma?: "always" | "never" | "off" | undefined;
            sentenceCaseHeadings?: boolean | undefined;
            spelling?: "off" | "uk" | "us" | undefined;
        };
        locale: string;
        preferredTerms: {
            avoid: string;
            matchCase?: boolean | undefined;
            use: string;
        }[];
        rules: string[];
        voice: string;
    }[];
    preferredTerms: {
        avoid: string;
        matchCase?: boolean | undefined;
        use: string;
    }[];
    properNouns: string[];
    rules: string[];
    voice: string;
}, {
    /** Voice and tone, in the team's words. */
    voice: import("convex/values").VString<string, "required">;
    /** Who the content is for. */
    audience: import("convex/values").VString<string, "required">;
    dos: import("convex/values").VArray<string[], import("convex/values").VString<string, "required">, "required">;
    donts: import("convex/values").VArray<string[], import("convex/values").VString<string, "required">, "required">;
    bannedTerms: import("convex/values").VArray<{
        matchCase?: boolean | undefined;
        reason?: string | undefined;
        replacement?: string | undefined;
        term: string;
    }[], import("convex/values").VObject<{
        matchCase?: boolean | undefined;
        reason?: string | undefined;
        replacement?: string | undefined;
        term: string;
    }, {
        term: import("convex/values").VString<string, "required">;
        /** What to write instead; the linter offers it as a quick fix. */
        replacement: import("convex/values").VString<string | undefined, "optional">;
        /** Why it's banned, shown with the issue. */
        reason: import("convex/values").VString<string | undefined, "optional">;
        /** Match only this exact capitalization; by default any capitalization matches. */
        matchCase: import("convex/values").VBoolean<boolean | undefined, "optional">;
    }, "required", "matchCase" | "reason" | "replacement" | "term">, "required">;
    preferredTerms: import("convex/values").VArray<{
        avoid: string;
        matchCase?: boolean | undefined;
        use: string;
    }[], import("convex/values").VObject<{
        avoid: string;
        matchCase?: boolean | undefined;
        use: string;
    }, {
        use: import("convex/values").VString<string, "required">;
        avoid: import("convex/values").VString<string, "required">;
        matchCase: import("convex/values").VBoolean<boolean | undefined, "optional">;
    }, "required", "avoid" | "matchCase" | "use">, "required">;
    /** Free-text style rules: AI follows them, and "Check with AI" reviews text against them. */
    rules: import("convex/values").VArray<string[], import("convex/values").VString<string, "required">, "required">;
    checks: import("convex/values").VObject<{
        maxSentenceWords: number;
        noExclamationMarks: boolean;
        oxfordComma: "always" | "never" | "off";
        sentenceCaseHeadings: boolean;
        spelling: "off" | "uk" | "us";
    }, {
        /** The most words a sentence may have; 0 for no limit. */
        maxSentenceWords: import("convex/values").VFloat64<number, "required">;
        sentenceCaseHeadings: import("convex/values").VBoolean<boolean, "required">;
        noExclamationMarks: import("convex/values").VBoolean<boolean, "required">;
        oxfordComma: import("convex/values").VUnion<"always" | "never" | "off", import("convex/values").VLiteral<"always" | "never" | "off", "required">[], "required", never>;
        spelling: import("convex/values").VUnion<"off" | "uk" | "us", import("convex/values").VLiteral<"off" | "uk" | "us", "required">[], "required", never>;
    }, "required", "maxSentenceWords" | "noExclamationMarks" | "oxfordComma" | "sentenceCaseHeadings" | "spelling">;
    /** Names that keep their capitals in sentence-case headings (product names, places). */
    properNouns: import("convex/values").VArray<string[], import("convex/values").VString<string, "required">, "required">;
    locales: import("convex/values").VArray<{
        bannedTerms: {
            matchCase?: boolean | undefined;
            reason?: string | undefined;
            replacement?: string | undefined;
            term: string;
        }[];
        checks: {
            maxSentenceWords?: number | undefined;
            noExclamationMarks?: boolean | undefined;
            oxfordComma?: "always" | "never" | "off" | undefined;
            sentenceCaseHeadings?: boolean | undefined;
            spelling?: "off" | "uk" | "us" | undefined;
        };
        locale: string;
        preferredTerms: {
            avoid: string;
            matchCase?: boolean | undefined;
            use: string;
        }[];
        rules: string[];
        voice: string;
    }[], import("convex/values").VObject<{
        bannedTerms: {
            matchCase?: boolean | undefined;
            reason?: string | undefined;
            replacement?: string | undefined;
            term: string;
        }[];
        checks: {
            maxSentenceWords?: number | undefined;
            noExclamationMarks?: boolean | undefined;
            oxfordComma?: "always" | "never" | "off" | undefined;
            sentenceCaseHeadings?: boolean | undefined;
            spelling?: "off" | "uk" | "us" | undefined;
        };
        locale: string;
        preferredTerms: {
            avoid: string;
            matchCase?: boolean | undefined;
            use: string;
        }[];
        rules: string[];
        voice: string;
    }, {
        locale: import("convex/values").VString<string, "required">;
        /** Added to the voice for this locale, e.g. formality. */
        voice: import("convex/values").VString<string, "required">;
        bannedTerms: import("convex/values").VArray<{
            matchCase?: boolean | undefined;
            reason?: string | undefined;
            replacement?: string | undefined;
            term: string;
        }[], import("convex/values").VObject<{
            matchCase?: boolean | undefined;
            reason?: string | undefined;
            replacement?: string | undefined;
            term: string;
        }, {
            term: import("convex/values").VString<string, "required">;
            /** What to write instead; the linter offers it as a quick fix. */
            replacement: import("convex/values").VString<string | undefined, "optional">;
            /** Why it's banned, shown with the issue. */
            reason: import("convex/values").VString<string | undefined, "optional">;
            /** Match only this exact capitalization; by default any capitalization matches. */
            matchCase: import("convex/values").VBoolean<boolean | undefined, "optional">;
        }, "required", "matchCase" | "reason" | "replacement" | "term">, "required">;
        preferredTerms: import("convex/values").VArray<{
            avoid: string;
            matchCase?: boolean | undefined;
            use: string;
        }[], import("convex/values").VObject<{
            avoid: string;
            matchCase?: boolean | undefined;
            use: string;
        }, {
            use: import("convex/values").VString<string, "required">;
            avoid: import("convex/values").VString<string, "required">;
            matchCase: import("convex/values").VBoolean<boolean | undefined, "optional">;
        }, "required", "avoid" | "matchCase" | "use">, "required">;
        rules: import("convex/values").VArray<string[], import("convex/values").VString<string, "required">, "required">;
        checks: import("convex/values").VObject<{
            maxSentenceWords?: number | undefined;
            noExclamationMarks?: boolean | undefined;
            oxfordComma?: "always" | "never" | "off" | undefined;
            sentenceCaseHeadings?: boolean | undefined;
            spelling?: "off" | "uk" | "us" | undefined;
        }, {
            maxSentenceWords: import("convex/values").VFloat64<number | undefined, "optional">;
            sentenceCaseHeadings: import("convex/values").VBoolean<boolean | undefined, "optional">;
            noExclamationMarks: import("convex/values").VBoolean<boolean | undefined, "optional">;
            oxfordComma: import("convex/values").VUnion<"always" | "never" | "off" | undefined, import("convex/values").VLiteral<"always" | "never" | "off", "required">[], "optional", never>;
            spelling: import("convex/values").VUnion<"off" | "uk" | "us" | undefined, import("convex/values").VLiteral<"off" | "uk" | "us", "required">[], "optional", never>;
        }, "required", "maxSentenceWords" | "noExclamationMarks" | "oxfordComma" | "sentenceCaseHeadings" | "spelling">;
    }, "required", "bannedTerms" | "checks" | "checks.maxSentenceWords" | "checks.noExclamationMarks" | "checks.oxfordComma" | "checks.sentenceCaseHeadings" | "checks.spelling" | "locale" | "preferredTerms" | "rules" | "voice">, "required">;
    /** Refuse to publish an entry that uses a banned term. */
    blockPublishOnBannedTerms: import("convex/values").VBoolean<boolean, "required">;
}, "required", "audience" | "bannedTerms" | "blockPublishOnBannedTerms" | "checks" | "checks.maxSentenceWords" | "checks.noExclamationMarks" | "checks.oxfordComma" | "checks.sentenceCaseHeadings" | "checks.spelling" | "donts" | "dos" | "locales" | "preferredTerms" | "properNouns" | "rules" | "voice">;
export type BannedTerm = Infer<typeof bannedTermV>;
export type PreferredTerm = Infer<typeof preferredTermV>;
export type BrandChecks = Infer<typeof brandChecksV>;
export type BrandLocale = Infer<typeof brandLocaleV>;
export type BrandKit = Infer<typeof brandKitV>;
export declare const EMPTY_BRAND_KIT: BrandKit;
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
export declare function brandLocaleFor(kit: BrandKit, locale: string): BrandLocale | undefined;
/**
 * The kit as it applies to `locale`: the override's voice is added to the base voice, its terms
 * and rules are added (a term it lists replaces the base's), and its checks win.
 */
export declare function resolveBrandKit(kit: BrandKit, locale: string): ResolvedBrandKit;
/**
 * The brand kit as instructions for a model writing in `locale`; empty when the kit says
 * nothing. Every AI feature that writes content adds this to its instructions.
 */
export declare function brandInstructions(kit: BrandKit, locale: string): string;
