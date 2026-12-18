import { createHttpClient, type TypedDocument, ZeltoError } from "@zelto/client";

/** The deployment's HTTP actions URL and the site's API token: server only. */
export function zeltoConfig(): { url: string; token: string } {
  const config = useRuntimeConfig();
  const url = config.zeltoUrl || process.env.ZELTO_URL;
  const token = config.zeltoToken || process.env.ZELTO_TOKEN;
  if (!url || !token) {
    throw new Error("Set ZELTO_URL and ZELTO_TOKEN in examples/starter-nuxt/.env.local");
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
  const { url, token } = zeltoConfig();
  if (preview) {
    try {
      const drafts = createHttpClient({ url, token: preview, stega: true });
      return (await drafts.query(document, variables)).data;
    } catch (error) {
      // An expired preview link shows the published site.
      if (!(error instanceof ZeltoError) || error.code !== "UNAUTHENTICATED") throw error;
    }
  }
  return (await createHttpClient({ url, token }).query(document, variables)).data;
}
