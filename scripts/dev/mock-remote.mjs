#!/usr/bin/env node
/**
 * A tiny product API for trying remote content locally (docs/REMOTE-CONTENT.md).
 *
 *   node scripts/dev/mock-remote.mjs            # http://127.0.0.1:4545
 *   PORT=5000 MOCK_REMOTE_KEY=secret node scripts/dev/mock-remote.mjs
 *
 * Routes (each needs the header `x-api-key: <MOCK_REMOTE_KEY>`, default `dev-key-0123456789`):
 *   GET /products?q=<text>   products whose title contains the text
 *   GET /products/:id        one product, or 404
 *   GET /images/:id.svg      a placeholder image (no key needed)
 *
 * The deployment must allow private addresses while you use it:
 * `npx convex env set TESSERA_REMOTE_ALLOW_PRIVATE 1`, and remove it afterwards.
 */
import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 4545);
const key = process.env.MOCK_REMOTE_KEY ?? "dev-key-0123456789";
const base = `http://127.0.0.1:${port}`;

const products = [
  ["p-100", "Linen shirt", 59, "#6366f1"],
  ["p-101", "Wool sweater", 89, "#0ea5e9"],
  ["p-102", "Canvas tote", 24, "#10b981"],
  ["p-103", "Leather belt", 39, "#f59e0b"],
  ["p-104", "Rain jacket", 129, "#ef4444"],
].map(([id, title, price, color]) => ({
  id,
  title,
  price,
  currency: "EUR",
  inStock: id !== "p-103",
  color,
  image: `${base}/images/${id}.svg`,
  tags: ["mock", title.split(" ")[1]?.toLowerCase()],
}));

const send = (response, status, body) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
};

createServer((request, response) => {
  const url = new URL(request.url ?? "/", base);
  console.log(`${request.method} ${url.pathname}${url.search}`);
  const image = url.pathname.match(/^\/images\/([\w-]+)\.svg$/);
  if (image) {
    const color = products.find((product) => product.id === image[1])?.color ?? "#a1a1aa";
    response.writeHead(200, { "content-type": "image/svg+xml" });
    response.end(
      `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="12" fill="${color}"/></svg>`,
    );
    return;
  }
  if (request.headers["x-api-key"] !== key) return send(response, 401, { error: "Bad API key" });
  if (url.pathname === "/products") {
    const text = (url.searchParams.get("q") ?? "").toLowerCase();
    return send(response, 200, {
      items: products.filter((product) => product.title.toLowerCase().includes(text)),
    });
  }
  const one = url.pathname.match(/^\/products\/([\w-]+)$/);
  const product = one && products.find((candidate) => candidate.id === one[1]);
  if (product) return send(response, 200, product);
  send(response, 404, { error: "Not found" });
}).listen(port, "127.0.0.1", () => console.log(`Mock remote API on ${base} (key ${key})`));
