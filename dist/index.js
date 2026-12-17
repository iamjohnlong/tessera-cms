import {
  assetEmbedHtml,
  componentEmbedHtml,
  escapeHtml,
  renderRichText,
  richTextAssetIds,
  richTextComponents,
  richTextEmbeds,
  richTextToHtml,
  richTextToMarkdown,
  richTextToPlainText
} from "./chunk-ZM6P2RC5.js";

// ../core/src/webhooks.ts
var WEBHOOK_EVENTS = [
  "entry.create",
  "entry.update",
  "entry.publish",
  "entry.unpublish",
  "entry.delete",
  "entry.transition",
  /** An entry's variant was published to, or removed from, a stage, or deleted (PERS-01). */
  "variant.publish",
  "variant.unpublish",
  "variant.delete",
  "asset.create",
  /** An asset's file was replaced, keeping its id and URL (docs/ASSETS.md). */
  "asset.replace",
  "asset.delete",
  /** An environment alias was promoted or rolled back to another environment (ENV-02). */
  "environment.promote",
  /** A task was created, or marked done (COL-04, docs/COLLABORATION.md). */
  "task.create",
  "task.complete"
];
var SIGNATURE_HEADER = "Tessera-Signature";
var hex = (bytes) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
async function hmacHex(secret, message) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}
function equalStrings(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
function signatureOf(headers) {
  if (typeof headers.get === "function") return headers.get(SIGNATURE_HEADER) ?? void 0;
  const name = SIGNATURE_HEADER.toLowerCase();
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1];
  return Array.isArray(entry) ? entry[0] : typeof entry === "string" ? entry : void 0;
}
async function verifyWebhook(options) {
  const header = options.headers ? signatureOf(options.headers) : options.signature;
  const parts = new Map(
    (header ?? "").split(",").map((part) => {
      const [key = "", ...value] = part.trim().split("=");
      return [key, value.join("=")];
    })
  );
  const timestamp = Number(parts.get("t"));
  const signature = parts.get("v1");
  if (!Number.isInteger(timestamp) || !signature) return false;
  const now = Math.floor((options.now ?? Date.now()) / 1e3);
  if (Math.abs(now - timestamp) > (options.toleranceSeconds ?? 300)) return false;
  return equalStrings(signature, await hmacHex(options.secret, `${timestamp}.${options.body}`));
}

// src/client.ts
import { ConvexClient, ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";
var live = makeFunctionReference("graphql:live");
var feed = makeFunctionReference("changes:feed");
var countLive = makeFunctionReference("usage:countLive");
var TesseraError = class extends Error {
  errors;
  data;
  constructor(errors, data) {
    super(errors.map((error) => error.message).join("\n") || "The request failed");
    this.name = "TesseraError";
    this.errors = errors;
    this.data = data;
  }
  /** The first error's `extensions.code`, e.g. UNAUTHENTICATED or QUERY_TOO_BROAD. */
  get code() {
    return this.errors[0]?.extensions?.code;
  }
};
function parseResponse(body) {
  const result = JSON.parse(body);
  if (result.errors && result.errors.length > 0) throw new TesseraError(result.errors, result.data);
  if (result.data === void 0 || result.data === null) {
    throw new TesseraError([{ message: "The response has no data" }], null);
  }
  return result.data;
}
async function* iterateChanges(fetchPage, options = {}) {
  let since = options.since;
  while (!options.signal?.aborted) {
    const page = await fetchPage(since, options.limit);
    yield* page.data;
    since = page.cursor;
    if (page.hasMore) continue;
    if (!options.follow || options.signal?.aborted) return;
    const signal = options.signal;
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, options.pollIntervalMs ?? 5e3);
      signal?.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true }
      );
    });
  }
}
function parseChangePage(body) {
  const result = JSON.parse(body);
  if (result.error) {
    throw new TesseraError(
      [{ message: result.error.message, extensions: { code: result.error.code } }],
      null
    );
  }
  return { data: result.data ?? [], cursor: result.cursor ?? "", hasMore: result.hasMore ?? false };
}
function createClient(options) {
  const http = new ConvexHttpClient(options.url);
  let socket;
  const args = (query, variables) => ({
    token: options.token,
    // A typed document is a String object; Convex takes the text.
    query: String(query),
    ...variables ? { variables: JSON.stringify(variables) } : {},
    ...options.stega ? { stega: true } : {}
  });
  const report = (client) => {
    client.mutation(countLive, { token: options.token }).catch(() => void 0);
  };
  return {
    request: async (query, variables) => {
      report(http);
      return parseResponse(await http.query(live, args(query, variables)));
    },
    subscribe: (query, variables, onData, onError) => {
      socket ??= new ConvexClient(options.url);
      report(socket);
      const unsubscribe = socket.onUpdate(
        live,
        args(query, variables),
        (body) => {
          try {
            onData(parseResponse(body));
          } catch (error) {
            if (error instanceof TesseraError) onError?.(error);
            else throw error;
          }
        },
        (error) => onError?.(new TesseraError([{ message: error.message }], null))
      );
      return { unsubscribe };
    },
    changes: (changesOptions) => iterateChanges(
      async (since, limit) => parseChangePage(
        await http.query(feed, {
          token: options.token,
          ...since === void 0 ? {} : { since },
          ...limit === void 0 ? {} : { limit }
        })
      ),
      changesOptions
    ),
    close: async () => {
      await socket?.close();
      socket = void 0;
    }
  };
}
function onContentChange(client, query, variables, onChange) {
  let last;
  return client.subscribe(String(query), variables, (data) => {
    const next = JSON.stringify(data);
    if (last !== void 0 && last !== next) onChange();
    last = next;
  });
}
function createRestClient(options) {
  const read = async (path, params) => {
    const url = new URL(`/rest/v1/${path}`, options.url);
    const joined = (value) => typeof value === "string" ? value : value?.join(",");
    const query = {
      stage: params.stage,
      locale: joined(params.locale),
      select: joined(params.select),
      populate: params.populate === void 0 ? void 0 : String(params.populate),
      segments: joined(params.segments),
      where: params.where ? JSON.stringify(params.where) : void 0,
      orderBy: params.orderBy,
      first: params.first === void 0 ? void 0 : String(params.first),
      skip: params.skip === void 0 ? void 0 : String(params.skip),
      ...options.token ? {} : { project: options.project, environment: options.environment }
    };
    for (const [key, value] of Object.entries(query)) {
      if (value !== void 0) url.searchParams.set(key, value);
    }
    const response = await fetch(url, {
      headers: options.token ? { Authorization: `Bearer ${options.token}` } : {}
    });
    const body = await response.json().catch(() => ({}));
    if (response.ok) return body;
    if (response.status === 404 && body.error?.code === "NOT_FOUND") return null;
    throw new TesseraError(
      [
        {
          message: body.error?.message ?? `The request failed (${response.status})`,
          extensions: {
            code: body.error?.code ?? "HTTP_ERROR",
            ...body.error?.details === void 0 ? {} : { details: body.error.details }
          }
        }
      ],
      null
    );
  };
  return {
    list: async (collection, listOptions = {}) => {
      const body = await read(
        encodeURIComponent(collection),
        listOptions
      );
      if (!body) throw new TesseraError([{ message: `No collection "${collection}"` }], null);
      return body;
    },
    get: async (collection, id, readOptions = {}) => {
      const path = id ? `${encodeURIComponent(collection)}/${encodeURIComponent(id)}` : encodeURIComponent(collection);
      return (await read(path, readOptions))?.data ?? null;
    }
  };
}

// src/http.ts
function cacheTagsOf(response) {
  const keys = response.headers.get("Surrogate-Key");
  const list = keys ? keys.split(" ") : (response.headers.get("Cache-Tag") ?? "").split(",");
  return list.map((tag) => tag.trim()).filter(Boolean);
}
var MAX_GET_URL_LENGTH = 6e3;
function hasMutation(document) {
  const nameAt = /[_A-Za-z][_0-9A-Za-z]*/y;
  let depth = 0;
  let definitionStart = true;
  let index = 0;
  while (index < document.length) {
    const char = document.charAt(index);
    if (char === "#") {
      const end = document.indexOf("\n", index);
      index = end === -1 ? document.length : end + 1;
    } else if (document.startsWith('"""', index)) {
      index += 3;
      while (index < document.length && !document.startsWith('"""', index)) {
        index += document.startsWith('\\"""', index) ? 4 : 1;
      }
      index += 3;
    } else if (char === '"') {
      index += 1;
      while (index < document.length && document[index] !== '"' && document[index] !== "\n") {
        index += document[index] === "\\" ? 2 : 1;
      }
      index += 1;
    } else if (char === "{" || char === "(" || char === "[") {
      depth += 1;
      definitionStart = false;
      index += 1;
    } else if (char === "}" || char === ")" || char === "]") {
      depth = Math.max(0, depth - 1);
      if (depth === 0 && char === "}") definitionStart = true;
      index += 1;
    } else {
      nameAt.lastIndex = index;
      const name = nameAt.exec(document)?.[0];
      if (!name) {
        index += 1;
        continue;
      }
      if (depth === 0 && definitionStart) {
        if (name === "mutation") return true;
        definitionStart = false;
      }
      index += name.length;
    }
  }
  return false;
}
function createHttpClient(options) {
  const send = options.fetch ?? fetch;
  const query = async (document, variables, requestOptions) => {
    const text = String(document);
    const url = new URL("/graphql", options.url);
    url.searchParams.set("query", text);
    if (variables) url.searchParams.set("variables", JSON.stringify(variables));
    const fetchOptions = { ...options.fetchOptions, ...requestOptions?.fetchOptions };
    const headers = new Headers(fetchOptions.headers);
    if (options.token) headers.set("Authorization", `Bearer ${options.token}`);
    else if (options.project) {
      headers.set("X-Tessera-Project", options.project);
      if (options.environment) headers.set("X-Tessera-Environment", options.environment);
    }
    if (options.stega) headers.set("X-Tessera-Stega", "1");
    const get = url.href.length <= MAX_GET_URL_LENGTH && !hasMutation(text);
    if (!get) headers.set("Content-Type", "application/json");
    const response = await send(get ? url : new URL("/graphql", options.url), {
      ...fetchOptions,
      headers,
      ...get ? { method: "GET" } : { method: "POST", body: JSON.stringify({ query: text, variables: variables ?? null }) }
    });
    const body = await response.text();
    let data;
    try {
      data = parseResponse(body);
    } catch (error) {
      if (error instanceof TesseraError) throw error;
      throw new TesseraError(
        [
          {
            message: `The request failed (${response.status})`,
            extensions: { code: "HTTP_ERROR" }
          }
        ],
        null
      );
    }
    const control = response.headers.get("Cache-Control") ?? "";
    const sMaxAge = /(?:^|,)\s*s-maxage=(\d+)/.exec(control)?.[1];
    return {
      data,
      cacheTags: cacheTagsOf(response),
      maxAge: /\bpublic\b/.test(control) && sMaxAge !== void 0 ? Number(sMaxAge) : null,
      etag: response.headers.get("ETag")
    };
  };
  return {
    request: async (document, variables) => (await query(document, variables)).data,
    query
  };
}

// src/richTextTree.ts
function richTextTree(content) {
  return renderRichText(
    content,
    {
      // The walk passes these the entry and the item it matched in `content`.
      entry: (props) => ({ kind: "entry", ...props }),
      component: (props) => ({
        kind: "component",
        ...props
      })
    },
    {
      element: (tag, attrs, children) => {
        const defined = {};
        for (const [name, value] of Object.entries(attrs)) {
          if (value !== void 0) defined[name] = value;
        }
        return { kind: "element", tag, attrs: defined, children };
      },
      component: (render, props) => render(props),
      text: (text) => ({ kind: "text", text })
    }
  );
}
export {
  SIGNATURE_HEADER,
  TesseraError,
  WEBHOOK_EVENTS,
  assetEmbedHtml,
  cacheTagsOf,
  componentEmbedHtml,
  createClient,
  createHttpClient,
  createRestClient,
  escapeHtml,
  iterateChanges,
  onContentChange,
  parseChangePage,
  parseResponse,
  richTextAssetIds,
  richTextComponents,
  richTextEmbeds,
  richTextToHtml,
  richTextToMarkdown,
  richTextToPlainText,
  richTextTree,
  verifyWebhook
};
