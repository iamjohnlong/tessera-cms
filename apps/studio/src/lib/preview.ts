import { useConvexMutation } from "@tessera-cms/convex-solid";
import { type Accessor, createEffect, createSignal } from "solid-js";
import { z } from "zod";
import { api, type Id } from "./convex";

const sessionSchema = z.object({ token: z.string(), expiresAt: z.number() });
type PreviewSession = z.infer<typeof sessionSchema>;

/** Tokens are replaced this long before they expire, so an open preview never loses access. */
const RENEW_BEFORE_MS = 15 * 60 * 1000;

function readStored(key: string): PreviewSession | null {
  try {
    const parsed = sessionSchema.safeParse(JSON.parse(sessionStorage.getItem(key) ?? "null"));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * A preview token for the side-by-side preview of an environment: it reads drafts and expires
 * after a couple of hours. One is kept per browser tab (sessionStorage) and renewed in the
 * background while the preview stays open. Undefined until the first one arrives.
 */
export function createPreviewToken(
  environmentId: Accessor<Id<"environments">>,
): Accessor<string | undefined> {
  const startSession = useConvexMutation(api.previews.startSession);
  const [session, setSession] = createSignal<PreviewSession>();

  createEffect(environmentId, (id) => {
    const key = `tessera:preview:${id}`;
    let timer = 0;
    let stopped = false;

    const use = (next: PreviewSession) => {
      setSession(next);
      timer = window.setTimeout(renew, Math.max(0, next.expiresAt - RENEW_BEFORE_MS - Date.now()));
    };
    const renew = () => {
      void startSession({ environmentId: id }).then((next) => {
        if (stopped) return;
        sessionStorage.setItem(key, JSON.stringify(next));
        use(next);
      });
    };

    const stored = readStored(key);
    if (stored && stored.expiresAt - RENEW_BEFORE_MS > Date.now()) use(stored);
    else renew();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  });

  return () => session()?.token;
}
