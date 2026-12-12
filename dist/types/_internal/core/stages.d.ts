/**
 * Content stages. Every environment has the system stages DRAFT (where edits go) and PUBLISHED;
 * custom stages (QA, STAGING, …) sit beside them and receive copies of the DRAFT on publish.
 */
export declare const DRAFT_STAGE = "DRAFT";
export declare const PUBLISHED_STAGE = "PUBLISHED";
/**
 * A stage's apiId: upper case like DRAFT and PUBLISHED, so it's also a valid GraphQL enum value
 * and can't be mistaken for a field or model name.
 */
export declare const STAGE_API_ID_PATTERN: RegExp;
/** A stage's color: `#rrggbb`. */
export declare const STAGE_COLOR_PATTERN: RegExp;
/**
 * Whether a role limited to `publishStages` may publish into, or unpublish from, `stage`.
 * Absent means every stage.
 */
export declare function canPublishToStage(publishStages: readonly string[] | undefined, stage: string): boolean;
