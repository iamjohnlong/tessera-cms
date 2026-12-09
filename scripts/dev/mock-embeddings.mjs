#!/usr/bin/env node
/**
 * A tiny OpenAI-compatible embeddings API for trying semantic search locally without a key
 * (docs/SEMANTIC-SEARCH.md). Vectors are hashed bags of words: texts sharing words are close,
 * so results are sensible for testing, not for production.
 *
 *   node scripts/dev/mock-embeddings.mjs        # http://127.0.0.1:4546/v1
 *   PORT=5001 DIMENSIONS=1024 node scripts/dev/mock-embeddings.mjs
 *
 * Route: POST /v1/embeddings with `{ input: string | string[], dimensions? }`, any bearer key.
 *
 * Point the deployment at it while you use it, and remove the variables afterwards:
 *   npx convex env set TESSERA_EMBEDDINGS_PROVIDER openai
 *   npx convex env set OPENAI_API_KEY mock
 *   npx convex env set TESSERA_EMBEDDINGS_BASE_URL http://127.0.0.1:4546/v1
 * Vectors have DIMENSIONS (default 1024) entries, which must match TESSERA_EMBEDDINGS_DIMENSIONS.
 */
import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 4546);
const defaultDimensions = Number(process.env.DIMENSIONS ?? 1024);

const STOP_WORDS = new Set(
  "a an and are as at be by for from has have how i in is it its of on or our that the this to we what with you your".split(
    " ",
  ),
);

/** Lowercased words without stop words, plurals folded ("cats" → "cat"). */
const wordsOf = (text) =>
  (text.toLowerCase().match(/\p{L}[\p{L}\p{N}]*/gu) ?? [])
    .filter((word) => !STOP_WORDS.has(word))
    .map((word) => (word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word));

/** FNV-1a: a word's stable slot. */
function hash(word) {
  let value = 0x811c9dc5;
  for (const char of word) {
    value ^= char.codePointAt(0) ?? 0;
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value;
}

function embed(text, dimensions) {
  const vector = new Array(dimensions).fill(0);
  for (const word of wordsOf(text)) {
    const slot = hash(word);
    // The sign spreads unrelated words apart instead of all adding up.
    vector[slot % dimensions] += slot & 1 ? 1 : -1;
  }
  const length = Math.hypot(...vector);
  if (length === 0) {
    vector[0] = 1;
    return vector;
  }
  return vector.map((value) => value / length);
}

const send = (response, status, body) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
};

createServer((request, response) => {
  if (request.method !== "POST" || !request.url?.endsWith("/embeddings")) {
    return send(response, 404, { error: { message: "Only POST /v1/embeddings is served" } });
  }
  let raw = "";
  request.on("data", (chunk) => {
    raw += chunk;
  });
  request.on("end", () => {
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return send(response, 400, { error: { message: "The body isn't JSON" } });
    }
    const inputs = Array.isArray(body.input) ? body.input : [body.input];
    if (!inputs.every((input) => typeof input === "string")) {
      return send(response, 400, { error: { message: "input must be text or a list of texts" } });
    }
    const dimensions = Number(body.dimensions ?? defaultDimensions);
    const tokens = inputs.reduce((sum, input) => sum + wordsOf(input).length, 0);
    console.log(`embedded ${inputs.length} text(s), ${tokens} words`);
    send(response, 200, {
      object: "list",
      data: inputs.map((input, index) => ({
        object: "embedding",
        index,
        embedding: embed(input, dimensions),
      })),
      model: body.model ?? "mock-embeddings",
      usage: { prompt_tokens: tokens, total_tokens: tokens },
    });
  });
}).listen(port, "127.0.0.1", () => {
  console.log(
    `Mock embeddings API on http://127.0.0.1:${port}/v1 (${defaultDimensions} dimensions)`,
  );
});
