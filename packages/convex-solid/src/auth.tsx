import { AuthClient, type AuthState, defaultStorage } from "@convex-dev/auth/browser";
import type { JSX } from "@solidjs/web";
import { type ConvexClient, ConvexHttpClient } from "convex/browser";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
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

  return {
    isLoading,
    isAuthenticated,
    signIn: async (mutation, args) => {
      const result = (await client.mutation(mutation, args)) as SignInResult<unknown>;
      if (result.status === "complete") await authClient.setSession(result.tokens);
      return result as FunctionReturnType<typeof mutation>;
    },
    signOut: () => authClient.signOut(),
  };
}
