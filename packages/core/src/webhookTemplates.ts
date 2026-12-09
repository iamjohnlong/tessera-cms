import { lookupVariable } from "./remote";
import type { WebhookEvent } from "./webhooks";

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
export const WEBHOOK_TEMPLATE_MAX_LENGTH = 16_384;
/** A rendered body is at most this long (the same cap as the standard payload). */
export const WEBHOOK_BODY_MAX_LENGTH = 256 * 1024;
const MAX_DEPTH = 20;
const MAX_PLACEHOLDERS = 200;

/** Who caused an event, for a webhook's source filter. */
export const WEBHOOK_SOURCES = ["member", "token", "app", "public"] as const;
export type WebhookSource = (typeof WEBHOOK_SOURCES)[number];

export class WebhookTemplateError extends Error {}

/** Keys that could reach an object's prototype; never valid in a path or a template key. */
const FORBIDDEN_KEYS: readonly string[] = ["__proto__", "prototype", "constructor"];

type Literal = { kind: "literal"; value: unknown };
type Path = { kind: "path"; path: string };
type Operand = Literal | Path;
interface Expression {
  head: Operand;
  filters: { name: string; args: Operand[] }[];
}

/** Text in `{{ }}`, per string: literal parts and expressions, in order. */
type StringPart = string | Expression;

type Node =
  | { kind: "value"; value: string | number | boolean | null }
  | { kind: "string"; parts: StringPart[] }
  | { kind: "array"; items: Node[] }
  | { kind: "object"; entries: [string, Node][] };

const PLACEHOLDER = /\{\{([\s\S]*?)\}\}/g;
const TOKEN =
  /\s*(?:("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(-?\d+(?:\.\d+)?)|([A-Za-z_$][\w$]*(?:(?:\.[A-Za-z_$][\w$]*)|(?:\.\d+)|(?:\[\d+\]))*)|(\||:|,))/y;

/** The tokens of an expression; throws on anything else. */
function tokenize(source: string): string[] {
  const tokens: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length) {
    if (/^\s*$/.test(source.slice(TOKEN.lastIndex))) break;
    const start = TOKEN.lastIndex;
    const match = TOKEN.exec(source);
    if (!match) {
      throw new WebhookTemplateError(
        `Unexpected "${source.slice(start).trim().slice(0, 20)}" in {{${source}}}`,
      );
    }
    tokens.push(match[0].trim());
  }
  return tokens;
}

function operandOf(token: string | undefined, source: string): Operand {
  if (token === undefined || token === "|" || token === ":" || token === ",") {
    throw new WebhookTemplateError(`Expected a value or a path in {{${source}}}`);
  }
  if (token.startsWith('"')) return { kind: "literal", value: JSON.parse(token) };
  if (token.startsWith("'")) {
    return {
      kind: "literal",
      value: JSON.parse(`"${token.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"')}"`),
    };
  }
  if (/^-?\d/.test(token)) return { kind: "literal", value: Number(token) };
  if (token === "true" || token === "false") return { kind: "literal", value: token === "true" };
  if (token === "null") return { kind: "literal", value: null };
  const path = token.replace(/\[(\d+)\]/g, ".$1");
  for (const key of path.split(".")) {
    if (FORBIDDEN_KEYS.includes(key))
      throw new WebhookTemplateError(`"${key}" can't be used in a path`);
  }
  return { kind: "path", path };
}

function parseExpression(source: string): Expression {
  const tokens = tokenize(source);
  let index = 0;
  const head = operandOf(tokens[index++], source);
  const filters: Expression["filters"] = [];
  while (index < tokens.length) {
    if (tokens[index++] !== "|") throw new WebhookTemplateError(`Expected "|" in {{${source}}}`);
    const name = tokens[index++] ?? "";
    if (!Object.hasOwn(FILTERS, name)) {
      throw new WebhookTemplateError(
        `Unknown filter "${name}"; use ${Object.keys(FILTERS).join(", ")}`,
      );
    }
    const args: Operand[] = [];
    if (tokens[index] === ":") {
      index++;
      args.push(operandOf(tokens[index++], source));
      while (tokens[index] === ",") {
        index++;
        args.push(operandOf(tokens[index++], source));
      }
    }
    filters.push({ name, args });
  }
  return { head, filters };
}

const asText = (value: unknown): string =>
  value === undefined || value === null
    ? ""
    : typeof value === "string"
      ? value
      : typeof value === "number" || typeof value === "boolean"
        ? String(value)
        : JSON.stringify(value);

/** The filters, by name: each takes the value and its arguments. */
const FILTERS: Record<string, (value: unknown, args: unknown[]) => unknown> = {
  default: (value, [fallback]) =>
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
      ? (fallback ?? null)
      : value,
  upper: (value) => asText(value).toUpperCase(),
  lower: (value) => asText(value).toLowerCase(),
  capitalize: (value) => {
    const text = asText(value);
    return text.charAt(0).toUpperCase() + text.slice(1);
  },
  truncate: (value, [length]) => {
    const text = asText(value);
    const max = typeof length === "number" && length > 0 ? Math.floor(length) : 100;
    return text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text;
  },
  join: (value, [separator]) =>
    Array.isArray(value) ? value.map(asText).join(asText(separator ?? ", ")) : asText(value),
  json: (value) => JSON.stringify(value ?? null),
  length: (value) =>
    Array.isArray(value) || typeof value === "string"
      ? value.length
      : typeof value === "object" && value !== null
        ? Object.keys(value).length
        : 0,
  first: (value) => (Array.isArray(value) ? (value[0] ?? null) : value),
  last: (value) => (Array.isArray(value) ? (value[value.length - 1] ?? null) : value),
  urlencode: (value) => encodeURIComponent(asText(value)),
  replace: (value, [search, replacement]) =>
    asText(value).split(asText(search)).join(asText(replacement)),
};

function parseString(text: string): Node {
  const parts: StringPart[] = [];
  let last = 0;
  for (const match of text.matchAll(PLACEHOLDER)) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    parts.push(parseExpression(match[1] ?? ""));
    last = match.index + match[0].length;
  }
  if (parts.length === 0) return { kind: "value", value: text };
  if (last < text.length) parts.push(text.slice(last));
  return { kind: "string", parts };
}

function toNode(value: unknown, depth: number, counter: { placeholders: number }): Node {
  if (depth > MAX_DEPTH)
    throw new WebhookTemplateError(`Nest the template at most ${MAX_DEPTH} levels deep`);
  if (typeof value === "string") {
    const node = parseString(value);
    if (node.kind === "string") {
      counter.placeholders += node.parts.filter((part) => typeof part !== "string").length;
      if (counter.placeholders > MAX_PLACEHOLDERS) {
        throw new WebhookTemplateError(`Use at most ${MAX_PLACEHOLDERS} placeholders`);
      }
    }
    return node;
  }
  if (Array.isArray(value)) {
    return { kind: "array", items: value.map((item) => toNode(item, depth + 1, counter)) };
  }
  if (typeof value === "object" && value !== null) {
    return {
      kind: "object",
      entries: Object.entries(value).map(([key, item]) => {
        if (FORBIDDEN_KEYS.includes(key)) throw new WebhookTemplateError(`"${key}" can't be a key`);
        return [key, toNode(item, depth + 1, counter)];
      }),
    };
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) {
    return { kind: "value", value };
  }
  throw new WebhookTemplateError("The template must be JSON");
}

/** Parses a template; throws a WebhookTemplateError saying what's wrong. */
function parseTemplate(text: string): Node {
  if (text.length > WEBHOOK_TEMPLATE_MAX_LENGTH) {
    throw new WebhookTemplateError(
      `Keep the template under ${WEBHOOK_TEMPLATE_MAX_LENGTH / 1024} KB`,
    );
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new WebhookTemplateError(
      `The template isn't valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return toNode(json, 0, { placeholders: 0 });
}

/** What's wrong with a template, or null when it can be rendered. */
export function checkWebhookTemplate(text: string): string | null {
  try {
    parseTemplate(text);
    return null;
  } catch (error) {
    if (error instanceof WebhookTemplateError) return error.message;
    throw error;
  }
}

/**
 * Renders a template against an event (`context`) into the request body's JSON text. Throws a
 * WebhookTemplateError when the template is invalid or the body would exceed `maxLength`.
 */
export function renderWebhookTemplate(
  text: string,
  context: Record<string, unknown>,
  maxLength = WEBHOOK_BODY_MAX_LENGTH,
): string {
  const root = parseTemplate(text);
  let budget = maxLength;
  const spend = (value: unknown) => {
    // Charge each inserted value before it lands, so repeated large values fail fast.
    budget -= typeof value === "string" ? value.length : (JSON.stringify(value) ?? "").length;
    if (budget < 0) {
      throw new WebhookTemplateError(`The body would be larger than ${maxLength / 1024} KB`);
    }
    return value;
  };
  const operand = (item: Operand) =>
    item.kind === "literal" ? item.value : (lookupVariable(context, item.path) ?? null);
  const evaluate = (expression: Expression): unknown => {
    let value = operand(expression.head);
    for (const filter of expression.filters) {
      const apply = FILTERS[filter.name];
      if (apply) value = apply(value, filter.args.map(operand));
    }
    return value;
  };
  const render = (node: Node): unknown => {
    switch (node.kind) {
      case "value":
        return spend(node.value);
      case "string": {
        const [only] = node.parts;
        if (node.parts.length === 1 && only !== undefined && typeof only !== "string") {
          return spend(evaluate(only) ?? null);
        }
        return node.parts
          .map((part) => spend(typeof part === "string" ? part : asText(evaluate(part))))
          .join("");
      }
      case "array":
        return node.items.map(render);
      case "object":
        return Object.fromEntries(node.entries.map(([key, item]) => [spend(key), render(item)]));
    }
  };
  const body = JSON.stringify(render(root));
  if (body.length > maxLength) {
    throw new WebhookTemplateError(`The body would be larger than ${maxLength / 1024} KB`);
  }
  return body;
}

/** Ready-made webhooks: a template and the events it suits. */
export interface WebhookPreset {
  label: string;
  description: string;
  /** The template; null sends the standard event payload. */
  template: string | null;
  events: WebhookEvent[];
  includePayload: boolean;
}

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

const SUMMARY =
  "{{ entry.model | default: 'Asset' }} {{ data.title | default: asset.fileName | default: entry.id }}";

export const WEBHOOK_PRESETS: Record<
  "generic" | "slack" | "discord" | "deployHook",
  WebhookPreset
> = {
  generic: {
    label: "Generic",
    description: "The standard event payload, signed. For your own services.",
    template: null,
    events: ["entry.publish", "entry.unpublish", "entry.delete"],
    includePayload: false,
  },
  slack: {
    label: "Slack message",
    description: "Posts a message to a Slack incoming webhook URL.",
    template: pretty({
      text: `{{ type }}: ${SUMMARY}`,
      blocks: [
        {
          type: "section",
          text: {
            type: "mrkdwn",
            text: `*<{{ links.studio }}|{{ data.title | default: entry.id | default: asset.fileName }}>*\n{{ entry.model | default: 'Asset' }} · \`{{ type }}\` in {{ environment }}`,
          },
        },
        {
          type: "context",
          elements: [{ type: "mrkdwn", text: "{{ project.slug }} · {{ createdAt }}" }],
        },
      ],
    }),
    events: ["entry.publish", "entry.unpublish"],
    includePayload: true,
  },
  discord: {
    label: "Discord message",
    description: "Posts a message to a Discord channel webhook URL.",
    template: pretty({
      content: `{{ type }}: ${SUMMARY}`,
      embeds: [
        {
          title: "{{ data.title | default: entry.id | default: asset.fileName | truncate: 256 }}",
          url: "{{ links.studio }}",
          description:
            "{{ entry.model | default: 'Asset' }} · {{ type }} in {{ environment }} ({{ project.slug }})",
          timestamp: "{{ createdAt }}",
        },
      ],
    }),
    events: ["entry.publish", "entry.unpublish"],
    includePayload: true,
  },
  deployHook: {
    label: "Vercel / Netlify deploy hook",
    description: "Triggers a site rebuild. Paste the deploy (build) hook URL; the body is ignored.",
    template: pretty({ trigger: "tessera", event: "{{ type }}", entry: "{{ entry.id }}" }),
    events: ["entry.publish", "entry.unpublish", "entry.delete"],
    includePayload: false,
  },
};
