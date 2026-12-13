import { AuthClient, type AuthState, defaultStorage } from "@convex-dev/auth/browser";
import type { JSX } from "@solidjs/web";
import { type ConvexClient, ConvexHttpClient } from "convex/browser";
import {
  type FunctionArgs,
  type FunctionReference,
  type FunctionReturnType,
  getFunctionName,
  makeFunctionReference,
} from "convex/server";
import {
  type Accessor,
  createContext,
  createMemo,
  createSignal,
  onSettled,
  useContext,
} from "solid-js";
import { ConvexContext } from "./context";

/** The Convex Auth core functions the app exports from `convex/auth.ts`. */
export interface ConvexAuthApi {
  refreshSession: FunctionReference<"mutation">;
  signOut: FunctionReference<"mutation">;
  isAuthenticated: FunctionReference<"query">;
}

type TokenBundle = Parameters<AuthClient["setSession"]>[0];

/** What a sign-in method's mutation resolves to. */
export type SignInResult<UserError> =
  | { status: "complete"; tokens: TokenBundle }
  | { status: "error"; userError: UserError };

/** An OAuth method's `startSignInWith…` mutation. */
export type OAuthStartRef = FunctionReference<
  "mutation",
  "public",
  { redirectTo: string },
  { redirect: string; state: string }
>;
/** An OAuth method's `completeSignInWith…` mutation. */
export type OAuthCompleteRef = FunctionReference<
  "mutation",
  "public",
  { code: string; state: string },
  SignInResult<{ error: string }>
>;
/** The email-link method's `sendEmailMagicLink` mutation. */
export type EmailLinkSendRef = FunctionReference<
  "mutation",
  "public",
  { email: string },
  { success: true; browserSecret: string } | { success: false; userError: { error: string } }
>;
/** The email-link method's `signInWithEmailMagicLink` mutation. */
export type EmailLinkSignInRef = FunctionReference<
  "mutation",
  "public",
  { emailCode: string; browserSecret: string },
  SignInResult<{ error: string }>
>;

/** The outcome of returning to the app from a provider or an emailed link. */
export type RedirectSignIn =
  | { status: "none" }
  | { status: "complete" }
  | { status: "error"; error: string };

/** The query parameters Convex Auth's OAuth callback appends to `redirectTo`. */
const OAUTH_CODE_PARAM = "convexAuthCode";
const OAUTH_ERROR_PARAM = "convexAuthError";
/** The query parameter Convex Auth's email links carry. */
const EMAIL_CODE_PARAM = "code";
/** The pending OAuth flow lives in the tab that started it; the link's secret in the browser. */
const OAUTH_FLOW_KEY = "tessera:auth:oauthFlow";
const EMAIL_SECRET_KEY = "tessera:auth:emailLinkSecret";

export interface ConvexAuth {
  /** True until the stored session is loaded and the backend has confirmed or rejected it. */
  isLoading: Accessor<boolean>;
  /** True once the backend accepted the access token. */
  isAuthenticated: Accessor<boolean>;
  /** Runs a sign-in method's mutation and adopts the session it returns. */
  signIn: <Mutation extends FunctionReference<"mutation">>(
    mutation: Mutation,
    args: FunctionArgs<Mutation>,
  ) => Promise<FunctionReturnType<Mutation>>;
  signOut: () => Promise<void>;
  /**
   * Starts an OAuth sign-in: Convex Auth mints the state, this tab keeps it, and the result is
   * the provider URL to open. The provider returns to `redirectTo` (an allowed origin).
   * Called while signed in, the provider account is linked to the signed-in user. `args` are
   * extra arguments of `start` (enterprise SSO's takes the email it routes by);
   * `completeArgs` are kept with the flow and passed to `complete` (e.g. an invitation).
   */
  startOAuth: (
    start: OAuthStartRef,
    complete: OAuthCompleteRef,
    redirectTo: string,
    args?: Record<string, string>,
    completeArgs?: Record<string, string>,
  ) => Promise<URL>;
  /** Emails a sign-in link and keeps its browser secret: the link works only in this browser. */
  sendEmailLink: (
    send: EmailLinkSendRef,
    email: string,
  ) => Promise<FunctionReturnType<EmailLinkSendRef>>;
  /**
   * Finishes a sign-in the page URL carries (an OAuth callback, or an emailed link when
   * `emailLink` is given, with `emailLinkArgs`), removing its parameters from the URL. "none"
   * when there is none.
   */
  completeRedirect: (
    emailLink?: EmailLinkSignInRef,
    emailLinkArgs?: Record<string, string>,
  ) => Promise<RedirectSignIn>;
}

const ConvexAuthContext = createContext<ConvexAuth>();

export function useConvexAuth(): ConvexAuth {
  const auth = useContext(ConvexAuthContext);
  if (!auth) throw new Error("useConvexAuth must be used inside <ConvexAuthProvider>");
  return auth;
}

/**
 * Provides the Convex client and a Convex Auth session (SPA mode, tokens in localStorage).
 * Built on `@convex-dev/auth/browser`, the framework-agnostic core of the React bindings.
 * `url` is the deployment URL; a server-side (disabled) ConvexClient can't report it.
 */
export function ConvexAuthProvider(props: {
  client: ConvexClient;
  url: string;
  api: ConvexAuthApi;
  children: JSX.Element;
}): JSX.Element {
  const auth = createConvexAuth(props.client, props.url, props.api);
  return (
    <ConvexContext value={props.client}>
      <ConvexAuthContext value={auth}>{props.children}</ConvexAuthContext>
    </ConvexContext>
  );
}

function createConvexAuth(client: ConvexClient, url: string, api: ConvexAuthApi): ConvexAuth {
  // Refresh and sign-out go over HTTP: the websocket client is paused while it waits for the
  // token a refresh would produce, so refreshing through it would deadlock.
  const http = new ConvexHttpClient(url);
  const authClient = new AuthClient({
    mode: "spa",
    authApi: {
      refreshSession: (refreshToken) => http.mutation(api.refreshSession, { refreshToken }),
      signOut: async (refreshToken) => {
        await http.mutation(api.signOut, { refreshToken });
      },
    },
    storage: defaultStorage(),
    storageNamespace: url,
  });

  const [clientState, setClientState] = createSignal<AuthState>(authClient.getSnapshot());
  /** The backend's verdict on the current token; null while it hasn't answered. */
  const [backendConfirmed, setBackendConfirmed] = createSignal<boolean | null>(null);
  /** Whether the websocket client currently holds our token fetcher; null before init. */
  let handedOver: boolean | null = null;
  let stopSessionWatch: (() => void) | undefined;

  // Mirrors ConvexProviderWithAuth: give the websocket client a token fetcher when the session
  // starts and take it away when it ends. Token refreshes go through the fetcher itself, so
  // re-calling `setAuth` on every new token would restart the handshake in a loop.
  const sync = () => {
    const state = authClient.getSnapshot();
    setClientState(state);
    if (state.isLoading || state.isAuthenticated === handedOver) return;
    handedOver = state.isAuthenticated;
    stopSessionWatch?.();
    stopSessionWatch = undefined;
    if (!state.isAuthenticated) {
      client.client.clearAuth();
      setBackendConfirmed(false);
      return;
    }
    setBackendConfirmed(null);
    client.setAuth(
      (args) => authClient.fetchAccessToken(args),
      (isAuthenticated) => {
        setBackendConfirmed(isAuthenticated);
        if (!isAuthenticated || stopSessionWatch) return;
        // A revoked session flips `isAuthenticated` to false; sign out locally right away.
        stopSessionWatch = client.onUpdate(api.isAuthenticated, {}, (live) => {
          if (live === false) void authClient.signOut();
        });
      },
    );
  };

  onSettled(() => {
    const unsubscribe = authClient.subscribe(sync);
    void authClient.init().then(sync);
    return () => {
      unsubscribe();
      stopSessionWatch?.();
      authClient.dispose();
    };
  });

  const isLoading = createMemo(
    () => clientState().isLoading || (clientState().isAuthenticated && backendConfirmed() === null),
  );
  const isAuthenticated = createMemo(
    () => clientState().isAuthenticated && backendConfirmed() === true,
  );

  const signIn: ConvexAuth["signIn"] = async (mutation, args) => {
    const result = (await client.mutation(mutation, args)) as SignInResult<unknown>;
    if (result.status === "complete") await authClient.setSession(result.tokens);
    return result as FunctionReturnType<typeof mutation>;
  };

  return {
    isLoading,
    isAuthenticated,
    signIn,
    signOut: () => authClient.signOut(),
    startOAuth: async (start, complete, redirectTo, args, completeArgs) => {
      const { redirect, state } = await client.mutation(start, { ...args, redirectTo });
      sessionStorage.setItem(
        OAUTH_FLOW_KEY,
        JSON.stringify({ state, complete: getFunctionName(complete), args: completeArgs }),
      );
      return new URL(redirect);
    },
    sendEmailLink: async (send, email) => {
      const result = await client.mutation(send, { email });
      if (result.success) localStorage.setItem(EMAIL_SECRET_KEY, result.browserSecret);
      return result;
    },
    completeRedirect: async (emailLink, emailLinkArgs) => {
      const url = new URL(window.location.href);
      const oauthCode = url.searchParams.get(OAUTH_CODE_PARAM);
      const oauthError = url.searchParams.get(OAUTH_ERROR_PARAM);
      const emailCode = emailLink ? url.searchParams.get(EMAIL_CODE_PARAM) : null;
      if (oauthCode === null && oauthError === null && emailCode === null)
        return { status: "none" };
      for (const param of [OAUTH_CODE_PARAM, OAUTH_ERROR_PARAM, EMAIL_CODE_PARAM]) {
        url.searchParams.delete(param);
      }
      window.history.replaceState(window.history.state, "", url);

      if (oauthCode !== null || oauthError !== null) {
        const raw = sessionStorage.getItem(OAUTH_FLOW_KEY);
        sessionStorage.removeItem(OAUTH_FLOW_KEY);
        if (oauthError !== null) return { status: "error", error: oauthError.toUpperCase() };
        const flow = raw
          ? (JSON.parse(raw) as {
              state: string;
              complete: string;
              args?: Record<string, string>;
            })
          : null;
        if (!flow || oauthCode === null) return { status: "error", error: "INVALID_FLOW" };
        const complete: OAuthCompleteRef = makeFunctionReference(flow.complete);
        const result = await signIn(complete, {
          ...flow.args,
          code: oauthCode,
          state: flow.state,
        });
        return result.status === "complete"
          ? { status: "complete" }
          : { status: "error", error: result.userError.error };
      }

      const browserSecret = localStorage.getItem(EMAIL_SECRET_KEY);
      if (!emailLink || emailCode === null || browserSecret === null) {
        return { status: "error", error: "OTHER_BROWSER" };
      }
      const result = await signIn(emailLink, { ...emailLinkArgs, emailCode, browserSecret });
      if (result.status === "complete") {
        localStorage.removeItem(EMAIL_SECRET_KEY);
        return { status: "complete" };
      }
      return { status: "error", error: result.userError.error };
    },
  };
}
