<script lang="ts" module>
import { createClient, onContentChange, type ZeltoClient } from "@zelto/client";

/** One WebSocket per token for the whole page. */
const clients = new Map<string, ZeltoClient>();
</script>

<script lang="ts">
  /**
   * Keeps server-loaded data current: it follows the page's query over Zelto's WebSocket and
   * reruns the page's `load` functions (`invalidateAll`) when its result changes: published
   * content, or drafts as they're saved in preview mode. Does nothing without
   * `PUBLIC_ZELTO_LIVE_URL`.
   */
  import { PUBLIC_ZELTO_LIVE_URL, PUBLIC_ZELTO_TOKEN } from "$app/env/public";
  import { invalidateAll } from "$app/navigation";
  import { page } from "$app/state";

  let { query, variables }: { query: string; variables: object } = $props();

  $effect(() => {
    const token = page.data.preview ?? PUBLIC_ZELTO_TOKEN;
    if (!PUBLIC_ZELTO_LIVE_URL || !token) return;
    let client = clients.get(token);
    if (!client) {
      client = createClient({ url: PUBLIC_ZELTO_LIVE_URL, token });
      clients.set(token, client);
    }
    const subscription = onContentChange(client, query, { ...variables }, () => invalidateAll());
    return () => subscription.unsubscribe();
  });
</script>
