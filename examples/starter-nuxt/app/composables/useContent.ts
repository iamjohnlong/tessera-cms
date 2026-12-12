import {
  createClient,
  onContentChange,
  type ResultOf,
  type TesseraClient,
  type VariablesOf,
} from "@tessera-cms/client";
import { QUERIES, type QueryName } from "#shared/queries";

/** One WebSocket per token for the whole page. */
const clients = new Map<string, TesseraClient>();

/**
 * One of the site's queries (`shared/queries.ts`), typed by its name: loaded through the
 * site's content endpoint while rendering on the server and on navigation, then kept current.
 * In the browser it follows the same query over Tessera's WebSocket and loads it again when its
 * result changes: published content, or drafts as they're saved in preview mode.
 */
export function useContent<TName extends QueryName>(
  name: TName,
  variables: () => VariablesOf<(typeof QUERIES)[TName]>,
) {
  type Result = ResultOf<(typeof QUERIES)[TName]>;
  // Forwards the visitor's cookies during server rendering (the preview cookie).
  const fetcher = useRequestFetch();
  const serialized = computed(() => JSON.stringify(variables()));
  const content = useAsyncData(
    () => `content:${name}:${serialized.value}`,
    () => fetcher<Result>(`/api/content/${name}`, { query: { variables: serialized.value } }),
  );

  const config = useRuntimeConfig().public;
  const preview = usePreview();
  if (import.meta.client) {
    watchEffect((onCleanup) => {
      const token = preview.value ?? config.tesseraToken;
      if (!config.tesseraLiveUrl || !token) return;
      let client = clients.get(token);
      if (!client) {
        client = createClient({ url: config.tesseraLiveUrl, token });
        clients.set(token, client);
      }
      const subscription = onContentChange(
        client,
        QUERIES[name],
        JSON.parse(serialized.value),
        () => void content.refresh(),
      );
      onCleanup(() => subscription.unsubscribe());
    });
  }
  return content;
}
