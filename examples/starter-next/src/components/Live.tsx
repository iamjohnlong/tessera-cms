"use client";

import { createClient, onContentChange, type TesseraClient } from "@tessera-cms/client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** One WebSocket per token for the whole page. */
const clients = new Map<string, TesseraClient>();

/**
 * Keeps a server-rendered page current: it follows the page's query over Tessera's WebSocket
 * and asks Next for the page again when its result changes. `token` is the visit's preview
 * token (drafts, as they're saved); without it the site's public token follows published
 * content. Renders nothing, and does nothing without `NEXT_PUBLIC_TESSERA_LIVE_URL`.
 */
export function Live(props: { query: string; variables: object; token: string | null }) {
  const router = useRouter();
  const variables = JSON.stringify(props.variables);
  const { query, token } = props;
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_TESSERA_LIVE_URL;
    const secret = token ?? process.env.NEXT_PUBLIC_TESSERA_TOKEN;
    if (!url || !secret) return;
    let client = clients.get(secret);
    if (!client) {
      client = createClient({ url, token: secret });
      clients.set(secret, client);
    }
    let again: ReturnType<typeof setTimeout> | undefined;
    const subscription = onContentChange(client, query, JSON.parse(variables), () => {
      router.refresh();
      // Published pages come from Next's cache, which the webhook (/api/revalidate) clears a
      // moment after the change reaches the browser.
      if (!token) again = setTimeout(() => router.refresh(), 1500);
    });
    return () => {
      clearTimeout(again);
      subscription.unsubscribe();
    };
  }, [router, query, variables, token]);
  return null;
}
