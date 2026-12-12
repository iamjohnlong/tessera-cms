import type { WebhookEvent } from "./webhooks.js";
/**
 * Webhook payload templates (EXT-03): a webhook can send its own JSON body instead of the
 * standard event, e.g. a Slack or Discord message. A template is JSON whose strings may hold
 * `{{ expression }}` placeholders:
 * - an expression is a variable path (`entry.model`, `data.title`, `data.tags[0]`) or a literal
 *   (`"text"`, `42`, `true`, `null`), followed by filters: `{{ data.title | default: entry.id |
 *   upper }}`;
 * - a string that is exactly one placeholder becomes the value with its type (an object, a
 *   number, null); any other placeholder becomes text inside the string.
 *
 * Templates are data, never code: they are parsed once and walked, paths read only own
 * properties, and the rendered body is capped, so a template can't run code, reach prototypes
 * or produce an unbounded body.
 */
/** A template's JSON text is at most this long. */
export declare const WEBHOOK_TEMPLATE_MAX_LENGTH = 16384;
/** A rendered body is at most this long (the same cap as the standard payload). */
export declare const WEBHOOK_BODY_MAX_LENGTH: number;
/** Who caused an event, for a webhook's source filter. */
export declare const WEBHOOK_SOURCES: readonly ["member", "token", "app", "public"];
export type WebhookSource = (typeof WEBHOOK_SOURCES)[number];
export declare class WebhookTemplateError extends Error {
}
/** What's wrong with a template, or null when it can be rendered. */
export declare function checkWebhookTemplate(text: string): string | null;
/**
 * Renders a template against an event (`context`) into the request body's JSON text. Throws a
 * WebhookTemplateError when the template is invalid or the body would exceed `maxLength`.
 */
export declare function renderWebhookTemplate(text: string, context: Record<string, unknown>, maxLength?: number): string;
/** Ready-made webhooks: a template and the events it suits. */
export interface WebhookPreset {
    label: string;
    description: string;
    /** The template; null sends the standard event payload. */
    template: string | null;
    events: WebhookEvent[];
    includePayload: boolean;
}
export declare const WEBHOOK_PRESETS: Record<"generic" | "slack" | "discord" | "deployHook", WebhookPreset>;
