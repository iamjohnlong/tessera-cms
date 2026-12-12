import { createHttpClient, TesseraError, type TypedDocument } from "@tessera-cms/client";

/** The deployment's HTTP actions URL and the site's API token: server only. */
export function tesseraConfig(): { url: string; token: string } {
  const config = useRuntimeConfig();
  const url = config.tesseraUrl || process.env.TESSERA_URL;
  const token = config.tesseraToken || process.env.TESSERA_TOKEN;
  if (!url || !token) {
    throw new Error("Set TESSERA_URL and TESSERA_TOKEN in examples/starter-nuxt/.env.local");
  }
  return { url, token };
}

/**
 * Runs a typed query (`shared/queries.ts`) over HTTP. `preview` is the visit's preview token:
 * it reads drafts, with stega so the visual editing overlay can link text to its field in the
 * Studio. Without it the site's own token reads published content.
 */
export async function readContent<TResult, TVariables>(
  document: TypedDocument<TResult, TVariables>,
  variables: TVariables,
  preview: string | null,
): Promise<TResult> {
  const { url, token } = tesseraConfig();
  if (preview) {
    try {
      const drafts = createHttpClient({ url, token: preview, stega: true });
      return (await drafts.query(document, variables)).data;
    } catch (error) {
      // An expired preview link shows the published site.
      if (!(error instanceof TesseraError) || error.code !== "UNAUTHENTICATED") throw error;
    }
  }
  return (await createHttpClient({ url, token }).query(document, variables)).data;
}
