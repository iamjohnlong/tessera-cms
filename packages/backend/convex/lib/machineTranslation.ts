import {
  fromPlaceholders,
  type InlineToken,
  machineXmlToTokens,
  signWebhook,
  TranslationFileError,
  tokensToMachineXml,
  toPlaceholders,
} from "@tessera-cms/core";
import { type Outbound, safeFetch } from "./remoteFetch";

/**
 * Translation connectors (L10N-08, docs/TRANSLATION-FILES.md): machine translation and
 * translation-memory services translate-from-locale can use instead of the AI model. Every
 * connector gets segments (core translationInline.ts: text with inline codes for formatting and
 * embeds) and answers with translated segments keeping those codes; segments it leaves out
 * stay untranslated.
 *
 * Built in:
 * - DeepL (`DEEPL_API_KEY`; keys ending in `:fx` use the free API), XML tag handling;
 * - Google Cloud Translation v2 (`GOOGLE_TRANSLATE_API_KEY`), HTML format;
 * - webhook connectors (a project's `translationConnectors`): a signed POST to the receiver.
 * Glossary terms marked "don't translate" are protected from translation in every connector.
 */

export interface MachineSegment {
  id: string;
  tokens: InlineToken[];
}

export interface MachineRequest {
  sourceLocale: string;
  targetLocale: string;
  segments: MachineSegment[];
  /** Terms to keep as they are (the glossary's "don't translate"). */
  doNotTranslate: string[];
  /** Approved term translations for the target locale (sent to webhook connectors). */
  terms?: { term: string; translation: string }[];
}

/** A translation connector: segment translations by segment id. */
export interface TranslationConnector {
  name: string;
  translate(request: MachineRequest): Promise<Map<string, InlineToken[]>>;
}

/** A connector's failure, in words for the person who asked. */
export class ConnectorError extends Error {}

const TIMEOUT_MS = 30_000;
/** The largest connector answer read (a batch is at most 200,000 characters of source). */
const MAX_ANSWER_BYTES = 5_000_000;

/** Which built-in connectors the deployment is configured for. */
export function builtInConnectors(): { deepl: boolean; google: boolean } {
  return {
    deepl: Boolean(process.env.DEEPL_API_KEY),
    google: Boolean(process.env.GOOGLE_TRANSLATE_API_KEY),
  };
}

/** Splits `items` into batches of at most `size` items and `maxChars` characters. */
function batches<T>(
  items: readonly T[],
  size: number,
  maxChars: number,
  length: (item: T) => number,
) {
  const result: T[][] = [];
  let current: T[] = [];
  let chars = 0;
  for (const item of items) {
    if (current.length > 0 && (current.length >= size || chars + length(item) > maxChars)) {
      result.push(current);
      current = [];
      chars = 0;
    }
    current.push(item);
    chars += length(item);
  }
  if (current.length > 0) result.push(current);
  return result;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Machine XML with "don't translate" terms wrapped in `open`…`close` (in text only). */
function protectTerms(
  tokens: readonly InlineToken[],
  terms: readonly string[],
  open: string,
  close: string,
): string {
  const xml = tokensToMachineXml(tokens);
  const used = terms.filter((term) => term.trim()).sort((a, b) => b.length - a.length);
  if (used.length === 0) return xml;
  const escaped = used.map((term) =>
    escapeRegExp(term.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")),
  );
  const pattern = new RegExp(`(${escaped.join("|")})`, "gi");
  // Tags are kept apart: their attributes hold code ids, never terms.
  return xml
    .split(/(<[^>]*>)/)
    .map((part) => (part.startsWith("<") ? part : part.replace(pattern, `${open}$1${close}`)))
    .join("");
}

/** A connector's answer as tokens, or undefined when it broke the markup. */
function tokensOf(xml: string): InlineToken[] | undefined {
  try {
    return machineXmlToTokens(xml);
  } catch (error) {
    if (error instanceof TranslationFileError) return undefined;
    throw error;
  }
}

/**
 * POSTs JSON and reads JSON back. `outbound` (the calling action's ctx) sends it through the SSRF
 * guard: required for webhook connectors, whose URL a project chose; DeepL and Google are fixed
 * public APIs and go out directly.
 */
async function postJson(
  url: string,
  init: { headers: Record<string, string>; body: string },
  service: string,
  outbound?: Outbound,
): Promise<unknown> {
  const headers = { "Content-Type": "application/json", ...init.headers };
  let response: { status: number; text: string };
  try {
    if (outbound) {
      response = await safeFetch(
        outbound,
        url,
        { method: "POST", headers, body: init.body },
        { timeoutMs: TIMEOUT_MS, maxBytes: MAX_ANSWER_BYTES },
      );
    } else {
      const answer = await fetch(url, {
        method: "POST",
        headers,
        body: init.body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      response = { status: answer.status, text: await answer.text() };
    }
  } catch (error) {
    throw new ConnectorError(
      `${service} didn't answer: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const { text } = response;
  if (response.status < 200 || response.status >= 300) {
    const reason =
      response.status === 403 || response.status === 401
        ? "the API key was refused"
        : response.status === 456
          ? "the quota is used up"
          : response.status === 429
            ? "too many requests; try again shortly"
            : `HTTP ${response.status}`;
    throw new ConnectorError(`${service} failed: ${reason}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ConnectorError(`${service} answered with something other than JSON`);
  }
}

/** DeepL's source language: the base language, upper case. */
const deeplSource = (code: string) => (code.split("-")[0] ?? code).toUpperCase();

/** DeepL's target language: English and Portuguese need a variant, Chinese a script. */
export function deeplTarget(code: string): string {
  const [base = code, region] = code.split("-");
  const upper = base.toUpperCase();
  if (upper === "EN") return region?.toUpperCase() === "GB" ? "EN-GB" : "EN-US";
  if (upper === "PT") return region?.toUpperCase() === "BR" ? "PT-BR" : "PT-PT";
  if (upper === "ZH") {
    return region && /^(tw|hk|mo|hant)$/i.test(region) ? "ZH-HANT" : "ZH-HANS";
  }
  return upper;
}

/** DeepL (https://developers.deepl.com/docs/api-reference/translate), XML tag handling. */
export function deeplConnector(apiKey: string): TranslationConnector {
  const base = apiKey.endsWith(":fx") ? "https://api-free.deepl.com" : "https://api.deepl.com";
  return {
    name: "DeepL",
    async translate(request) {
      const found = new Map<string, InlineToken[]>();
      const texts = request.segments.map((segment) => ({
        id: segment.id,
        xml: protectTerms(segment.tokens, request.doNotTranslate, "<keep>", "</keep>"),
      }));
      for (const batch of batches(texts, 50, 100_000, (item) => item.xml.length)) {
        const body: unknown = await postJson(
          `${base}/v2/translate`,
          {
            headers: { Authorization: `DeepL-Auth-Key ${apiKey}` },
            body: JSON.stringify({
              text: batch.map((item) => item.xml),
              source_lang: deeplSource(request.sourceLocale),
              target_lang: deeplTarget(request.targetLocale),
              tag_handling: "xml",
              ignore_tags: ["keep", "ph"],
              preserve_formatting: true,
            }),
          },
          "DeepL",
        );
        const translations =
          typeof body === "object" && body !== null && "translations" in body
            ? body.translations
            : null;
        if (!Array.isArray(translations))
          throw new ConnectorError("DeepL's answer has no translations");
        for (const [index, item] of batch.entries()) {
          const answer: unknown = translations[index];
          const text =
            typeof answer === "object" && answer !== null && "text" in answer ? answer.text : null;
          if (typeof text !== "string") continue;
          const tokens = tokensOf(text.replace(/<\/?keep>/g, ""));
          if (tokens) found.set(item.id, tokens);
        }
      }
      return found;
    },
  };
}

/** Google's language codes: the base language, except Chinese and a few with regions. */
export function googleLanguage(code: string): string {
  const [base = code, region] = code.split("-");
  const lower = base.toLowerCase();
  if (lower === "zh") return region && /^(tw|hk|mo|hant)$/i.test(region) ? "zh-TW" : "zh-CN";
  if (lower === "pt" && region?.toUpperCase() === "PT") return "pt-PT";
  return lower;
}

/**
 * Google Cloud Translation v2 (https://cloud.google.com/translate/docs/reference/rest/v2/translate),
 * HTML format: formatting codes as `<span id="cN">`, standalone codes as `<img id="pN">`, terms to
 * keep in `<em class="notranslate">`.
 */
export function googleConnector(apiKey: string): TranslationConnector {
  const toHtml = (xml: string) =>
    xml
      .replace(/<pc id="([^"]*)">/g, '<span id="c$1">')
      .replace(/<\/pc>/g, "</span>")
      .replace(/<ph id="([^"]*)"><\/ph>/g, '<img id="p$1">');
  const fromHtml = (html: string) =>
    html
      .replace(/<em class="notranslate">([\s\S]*?)<\/em>/g, "$1")
      .replace(/<span id="c([^"]*)">/g, '<pc id="$1">')
      .replace(/<\/span>/g, "</pc>")
      .replace(/<img id="p([^"]*)"\s*\/?>/g, '<ph id="$1"/>');
  return {
    name: "Google Translate",
    async translate(request) {
      const found = new Map<string, InlineToken[]>();
      const texts = request.segments.map((segment) => ({
        id: segment.id,
        html: toHtml(
          protectTerms(segment.tokens, request.doNotTranslate, '<em class="notranslate">', "</em>"),
        ),
      }));
      for (const batch of batches(texts, 100, 25_000, (item) => item.html.length)) {
        const body: unknown = await postJson(
          `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(apiKey)}`,
          {
            headers: {},
            body: JSON.stringify({
              q: batch.map((item) => item.html),
              source: googleLanguage(request.sourceLocale),
              target: googleLanguage(request.targetLocale),
              format: "html",
            }),
          },
          "Google Translate",
        );
        const data = typeof body === "object" && body !== null && "data" in body ? body.data : null;
        const translations =
          typeof data === "object" && data !== null && "translations" in data
            ? data.translations
            : null;
        if (!Array.isArray(translations)) {
          throw new ConnectorError("Google Translate's answer has no translations");
        }
        for (const [index, item] of batch.entries()) {
          const answer: unknown = translations[index];
          const text =
            typeof answer === "object" && answer !== null && "translatedText" in answer
              ? answer.translatedText
              : null;
          if (typeof text !== "string") continue;
          const tokens = tokensOf(fromHtml(text));
          if (tokens) found.set(item.id, tokens);
        }
      }
      return found;
    },
  };
}

/**
 * A webhook connector: POSTs `{ type: "translation.request", sourceLocale, targetLocale,
 * segments: [{ id, text, xml }], doNotTranslate, terms }` signed with `Tessera-Signature`, and
 * reads `{ translations: [{ id, text }] }` (or `xml`) back. `text` uses `{1}…{/1}` and `{2/}`
 * placeholders for the codes; `xml` uses `<pc id>` and `<ph id/>`.
 */
export function webhookConnector(
  connector: { name: string; url: string; secret: string },
  outbound: Outbound,
): TranslationConnector {
  return {
    name: connector.name,
    async translate(request) {
      const found = new Map<string, InlineToken[]>();
      for (const batch of batches(
        request.segments,
        200,
        200_000,
        (item) => toPlaceholders(item.tokens).length,
      )) {
        const body = JSON.stringify({
          type: "translation.request",
          sourceLocale: request.sourceLocale,
          targetLocale: request.targetLocale,
          segments: batch.map((segment) => ({
            id: segment.id,
            text: toPlaceholders(segment.tokens),
            xml: tokensToMachineXml(segment.tokens),
          })),
          doNotTranslate: request.doNotTranslate,
          terms: request.terms ?? [],
        });
        const timestamp = Math.floor(Date.now() / 1000);
        const answer: unknown = await postJson(
          connector.url,
          {
            headers: { "Tessera-Signature": await signWebhook(connector.secret, timestamp, body) },
            body,
          },
          connector.name,
          outbound,
        );
        const translations =
          typeof answer === "object" && answer !== null && "translations" in answer
            ? answer.translations
            : null;
        if (!Array.isArray(translations)) {
          throw new ConnectorError(`${connector.name}'s answer has no translations`);
        }
        const ids = new Set(batch.map((segment) => segment.id));
        for (const item of translations) {
          if (typeof item !== "object" || item === null || !("id" in item)) continue;
          const id = String(item.id);
          if (!ids.has(id)) continue;
          const tokens =
            "xml" in item && typeof item.xml === "string"
              ? tokensOf(item.xml)
              : "text" in item && typeof item.text === "string"
                ? fromPlaceholders(item.text)
                : undefined;
          if (tokens) found.set(id, tokens);
        }
      }
      return found;
    },
  };
}
