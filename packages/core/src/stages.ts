/**
 * Content stages. Every environment has the system stages DRAFT (where edits go) and PUBLISHED;
 * custom stages (QA, STAGING, …) sit beside them and receive copies of the DRAFT on publish.
 */

export const DRAFT_STAGE = "DRAFT";
export const PUBLISHED_STAGE = "PUBLISHED";

/**
 * A stage's apiId: upper case like DRAFT and PUBLISHED, so it's also a valid GraphQL enum value
 * and can't be mistaken for a field or model name.
 */
export const STAGE_API_ID_PATTERN = /^[A-Z][A-Z0-9_]{0,31}$/;

/** A stage's color: `#rrggbb`. */
export const STAGE_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/**
 * Whether a role limited to `publishStages` may publish into, or unpublish from, `stage`.
 * Absent means every stage.
 */
export function canPublishToStage(
  publishStages: readonly string[] | undefined,
  stage: string,
): boolean {
  return publishStages === undefined || publishStages.includes(stage);
}
