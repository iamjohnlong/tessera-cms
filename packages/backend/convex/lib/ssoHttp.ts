import type { HttpRouter } from "convex/server";
import { internal } from "../_generated/api";
import { httpAction } from "../_generated/server";
import { generateSecret, hashToken } from "./apiTokens";
import { exchangeCode, OidcError, verifyIdToken } from "./oidc";
import { openSecret } from "./secrets";
import { callbackUrl, SECRET_PURPOSE } from "./sso";

/**
 * The OIDC redirect URI, `<CONVEX_SITE_URL>/sso/oidc/callback` (docs/SSO.md). It claims the
 * sign-in request by its state, redeems the code (PKCE + client secret), validates the id_token,
 * and sends the browser back to the Studio with a one-time `convexAuthCode`, which the tab that
 * started the sign-in redeems with its state (`auth.completeSignInWithSso`). Failures go back
 * as `convexAuthError=<CODE>`, like Convex Auth's own OAuth callbacks.
 */

function page(status: number, message: string) {
  const html = `<!doctype html><meta charset="utf-8"><title>Sign-in failed</title><body style="font:15px system-ui;margin:3rem auto;max-width:32rem"><h1 style="font-size:1.25rem">Sign-in failed</h1><p>${message}</p></body>`;
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function back(redirectTo: string, param: "convexAuthCode" | "convexAuthError", value: string) {
  const target = new URL(redirectTo);
  target.searchParams.set(param, value);
  return new Response(null, {
    status: 302,
    headers: { Location: target.toString(), "Cache-Control": "no-store" },
  });
}

export function registerSsoRoutes(http: HttpRouter) {
  http.route({
    path: "/sso/oidc/callback",
    method: "GET",
    handler: httpAction(async (ctx, request) => {
      const params = new URL(request.url).searchParams;
      const state = params.get("state");
      const claimed = state
        ? await ctx.runMutation(internal.sso.claimRequest, { stateHash: await hashToken(state) })
        : null;
      if (!claimed) {
        return page(
          400,
          "This sign-in expired or was already used. Go back to the sign-in page and start again.",
        );
      }
      const idpError = params.get("error");
      const code = params.get("code");
      if (idpError || !code) {
        await ctx.runMutation(internal.sso.dropRequest, { requestId: claimed.requestId });
        console.warn(
          `SSO: the IdP returned ${idpError ?? "no code"}`,
          params.get("error_description"),
        );
        return back(
          claimed.redirectTo,
          "convexAuthError",
          idpError === "access_denied" ? "ACCESS_DENIED" : "SSO_FAILED",
        );
      }
      try {
        const clientSecret = claimed.clientSecret
          ? await openSecret(claimed.clientSecret, SECRET_PURPOSE)
          : undefined;
        const idToken = await exchangeCode({
          tokenEndpoint: claimed.tokenEndpoint,
          tokenAuthMethod: claimed.tokenAuthMethod,
          clientId: claimed.clientId,
          clientSecret,
          code,
          redirectUri: callbackUrl(),
          codeVerifier: claimed.codeVerifier,
        });
        const identity = await verifyIdToken(idToken, {
          issuer: claimed.issuer,
          clientId: claimed.clientId,
          jwksUri: claimed.jwksUri,
          nonce: claimed.nonce,
          domains: claimed.domains,
          trustEmail: claimed.trustEmail,
        });
        const ticket = generateSecret("");
        await ctx.runMutation(internal.sso.issueTicket, {
          requestId: claimed.requestId,
          ticketHash: await hashToken(ticket),
          identity,
        });
        return back(claimed.redirectTo, "convexAuthCode", ticket);
      } catch (error) {
        await ctx.runMutation(internal.sso.dropRequest, { requestId: claimed.requestId });
        console.error("SSO callback failed:", error instanceof Error ? error.message : error);
        return back(
          claimed.redirectTo,
          "convexAuthError",
          error instanceof OidcError ? error.code : "SSO_FAILED",
        );
      }
    }),
  });
}
