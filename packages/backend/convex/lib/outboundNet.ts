"use node";

import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { Readable } from "node:stream";

/**
 * The network half of the guarded fetch (convex/outbound.ts): name resolution, and a request
 * that connects to an address already checked. Tests replace this module (test/outbound.ts).
 */

export interface ResolvedAddress {
  address: string;
  family: number;
}

/** Every address `hostname` resolves to (A and AAAA), as the system resolver answers. */
export async function resolveHost(hostname: string): Promise<ResolvedAddress[]> {
  return await lookup(hostname, { all: true, verbatim: true });
}

/**
 * Kept-alive connections, per host name and port. Every socket in them was opened through the
 * pinned lookup below, so a reused one goes to an address that was checked; each request is
 * still checked (resolved again) before it gets here.
 */
const agents = {
  http: new http.Agent({ keepAlive: true }),
  https: new https.Agent({ keepAlive: true }),
};

/**
 * Sends one request to `pinned` (an address `url`'s host name resolved to and that was checked):
 * the Host header and TLS server name stay the URL's, so certificates are verified against the
 * name. A new connection gets no other lookup, so nothing reaches an address that wasn't
 * checked. Redirects aren't followed.
 */
export function send(
  url: URL,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string | ArrayBuffer;
    signal: AbortSignal;
  },
  pinned: ResolvedAddress,
): Promise<Response> {
  const pinnedLookup: LookupFunction = (_hostname, options, callback) => {
    if (options.all) callback(null, [pinned]);
    else callback(null, pinned.address, pinned.family);
  };
  return new Promise((resolve, reject) => {
    const secure = url.protocol === "https:";
    const request = (secure ? https : http).request(
      url,
      {
        method: init.method,
        headers: init.headers,
        signal: init.signal,
        agent: secure ? agents.https : agents.http,
        lookup: pinnedLookup,
      },
      (response) => {
        const headers = new Headers();
        for (const [name, value] of Object.entries(response.headers)) {
          for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
            headers.append(name, item);
          }
        }
        const status = response.statusCode ?? 502;
        const empty = init.method === "HEAD" || status === 204 || status === 205 || status === 304;
        if (empty) response.resume();
        resolve(
          new Response(empty ? null : (Readable.toWeb(response) as ReadableStream<Uint8Array>), {
            status,
            headers,
          }),
        );
      },
    );
    request.on("error", reject);
    if (init.body !== undefined) {
      request.write(typeof init.body === "string" ? init.body : new Uint8Array(init.body));
    }
    request.end();
  });
}
