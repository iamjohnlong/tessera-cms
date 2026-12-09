/**
 * The postMessage protocol between a preview (the overlay, in the Studio's preview iframe) and
 * the Studio. Every message is a plain object tagged with its sender and the protocol version.
 *
 * 1. The overlay posts `ready` to its parent window, once per Studio origin it trusts.
 * 2. The Studio checks that `ready` came from its own preview frame and that frame's origin, then
 *    answers `hello` with a fresh `session` and what it's editing.
 * 3. From then on the overlay accepts messages only from that origin with that session, and
 *    sends `focus` and `block` with the session; the Studio accepts them only from its frame.
 *
 * Both sides validate every message with the parsers below and drop anything else.
 */

export const PROTOCOL_VERSION = 1;
export const PREVIEW_SOURCE = "tessera-preview";
export const STUDIO_SOURCE = "tessera-studio";

/** A field of an entry, as the bridge names it. */
export interface FieldTarget {
  entry: string;
  /**
   * `title`, `seo.metaTitle`, `blocks[2].heading`, or a block itself: `blocks[2]`; a block may be
   * named by its item id instead: `blocks[id=cmp_x1y2z3].heading`.
   */
  path: string;
}

/**
 * A change to a list of blocks (a component list field) of the entry the Studio is editing.
 * Move and remove may name the block's component (`type`) as the preview shows it, so the Studio
 * can refuse a position that no longer holds that block.
 */
export type BlockOp =
  | { kind: "move"; entry: string; field: string; from: number; to: number; type?: string }
  | { kind: "remove"; entry: string; field: string; index: number; type?: string }
  | { kind: "insert"; entry: string; field: string; index: number; component: string };

/** A block type a list takes. */
export interface BlockType {
  apiId: string;
  displayName: string;
}

/** What the Studio is editing, sent with `hello` (and again when it changes). */
export interface EditingContext {
  entry: string;
  model: string;
  locale: string;
  /** The entry's top-level block lists: field apiId → the block types it takes. */
  blockFields: Record<string, BlockType[]>;
  /** Field names for hover labels: `<path without indices>` → display name, e.g. `blocks.heading`. */
  labels: Record<string, string>;
}

export type PreviewMessage =
  | { type: "ready"; url: string }
  | {
      type: "focus";
      session: string;
      target: FieldTarget & { model: string; locale: string };
    }
  | { type: "block"; session: string; op: BlockOp };

export type StudioMessage =
  | { type: "hello"; session: string; context: EditingContext }
  | { type: "highlight"; session: string; target: FieldTarget | null };

type Envelope<T> = T & { source: string; version: number };

const PATH_PATTERN =
  /^[A-Za-z][A-Za-z0-9_]*(?:\[\d{1,4}\]|\[id=[A-Za-z0-9][A-Za-z0-9_-]{0,63}\]|\.[A-Za-z][A-Za-z0-9_]*)*$/;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const API_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const LOCALE_PATTERN = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const MAX_INDEX = 9999;

type Fields = Record<string, unknown>;
const isRecord = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const matches = (value: unknown, pattern: RegExp): value is string =>
  typeof value === "string" && pattern.test(value);
const isIndex = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_INDEX;
const isSession = (value: unknown): value is string =>
  typeof value === "string" && value.length >= 16 && value.length <= 64;

/**
 * A field path: `title`, `seo.metaTitle`, `blocks[2].heading`, `blocks[2]`. A block is named by
 * its position or, as content source maps name it, by its item id: `blocks[id=cmp_x1y2z3]`.
 */
export const isFieldPath = (value: unknown): value is string => matches(value, PATH_PATTERN);

function parseTarget(value: unknown): FieldTarget | null {
  if (!isRecord(value) || !matches(value.entry, ID_PATTERN) || !isFieldPath(value.path)) {
    return null;
  }
  return { entry: value.entry, path: value.path };
}

function parseBlockOp(value: unknown): BlockOp | null {
  if (!isRecord(value) || !matches(value.entry, ID_PATTERN)) return null;
  if (!matches(value.field, API_ID_PATTERN)) return null;
  const { entry, field } = value;
  if (value.type !== undefined && !matches(value.type, API_ID_PATTERN)) return null;
  const expected = typeof value.type === "string" ? { type: value.type } : {};
  switch (value.kind) {
    case "move":
      return isIndex(value.from) && isIndex(value.to) && value.from !== value.to
        ? { kind: "move", entry, field, from: value.from, to: value.to, ...expected }
        : null;
    case "remove":
      return isIndex(value.index)
        ? { kind: "remove", entry, field, index: value.index, ...expected }
        : null;
    case "insert":
      return isIndex(value.index) && matches(value.component, API_ID_PATTERN)
        ? { kind: "insert", entry, field, index: value.index, component: value.component }
        : null;
    default:
      return null;
  }
}

function parseContext(value: unknown): EditingContext | null {
  if (!isRecord(value) || !matches(value.entry, ID_PATTERN)) return null;
  if (!matches(value.model, API_ID_PATTERN) || !matches(value.locale, LOCALE_PATTERN)) return null;
  if (!isRecord(value.blockFields) || !isRecord(value.labels)) return null;
  const blockFields: Record<string, BlockType[]> = {};
  for (const [field, types] of Object.entries(value.blockFields)) {
    if (!API_ID_PATTERN.test(field) || !Array.isArray(types)) return null;
    const parsed = types.flatMap((type: unknown) =>
      isRecord(type) && matches(type.apiId, API_ID_PATTERN) && typeof type.displayName === "string"
        ? [{ apiId: type.apiId, displayName: type.displayName.slice(0, 100) }]
        : [],
    );
    if (parsed.length !== types.length) return null;
    blockFields[field] = parsed;
  }
  const labels: Record<string, string> = {};
  for (const [path, label] of Object.entries(value.labels)) {
    if (typeof label === "string" && path.length <= 200) labels[path] = label.slice(0, 100);
  }
  return { entry: value.entry, model: value.model, locale: value.locale, blockFields, labels };
}

/** A message from a preview, or null when `data` isn't a valid one. */
export function parsePreviewMessage(data: unknown): PreviewMessage | null {
  if (!isRecord(data) || data.source !== PREVIEW_SOURCE || data.version !== PROTOCOL_VERSION) {
    return null;
  }
  switch (data.type) {
    case "ready":
      return typeof data.url === "string" && data.url.length <= 4096
        ? { type: "ready", url: data.url }
        : null;
    case "focus": {
      if (!isSession(data.session) || !isRecord(data.target)) return null;
      const target = parseTarget(data.target);
      const { model, locale } = data.target;
      if (!target || !matches(model, API_ID_PATTERN) || !matches(locale, LOCALE_PATTERN)) {
        return null;
      }
      return { type: "focus", session: data.session, target: { ...target, model, locale } };
    }
    case "block": {
      const op = parseBlockOp(data.op);
      return isSession(data.session) && op ? { type: "block", session: data.session, op } : null;
    }
    default:
      return null;
  }
}

/** A message from the Studio, or null when `data` isn't a valid one. */
export function parseStudioMessage(data: unknown): StudioMessage | null {
  if (!isRecord(data) || data.source !== STUDIO_SOURCE || data.version !== PROTOCOL_VERSION) {
    return null;
  }
  if (!isSession(data.session)) return null;
  switch (data.type) {
    case "hello": {
      const context = parseContext(data.context);
      return context ? { type: "hello", session: data.session, context } : null;
    }
    case "highlight": {
      if (data.target === null) return { type: "highlight", session: data.session, target: null };
      const target = parseTarget(data.target);
      return target ? { type: "highlight", session: data.session, target } : null;
    }
    default:
      return null;
  }
}

/** `message` in its envelope, ready for postMessage. */
export const previewEnvelope = (message: PreviewMessage): Envelope<PreviewMessage> => ({
  ...message,
  source: PREVIEW_SOURCE,
  version: PROTOCOL_VERSION,
});

export const studioEnvelope = (message: StudioMessage): Envelope<StudioMessage> => ({
  ...message,
  source: STUDIO_SOURCE,
  version: PROTOCOL_VERSION,
});

/**
 * The path's list positions and item ids dropped, for labels: `blocks[2].heading` and
 * `blocks[id=cmp_x1y2z3].heading` → `blocks.heading`.
 */
export const labelKey = (path: string): string => path.replace(/\[(?:\d+|id=[^\]]+)\]/g, "");
