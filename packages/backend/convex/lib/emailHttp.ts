import type { HttpRouter } from "convex/server";
import { internal } from "../_generated/api";
import { httpAction } from "../_generated/server";
import { studioUrl } from "./email";
import { emailMessages, escapeHtml, renderPage } from "./emailTemplates";
import { limitIp } from "./rateLimits";

/**
 * The signed links in emails (docs/NOTIFICATIONS.md), on the deployment's HTTP actions:
 * - `/email/unsubscribe?token=…`: GET shows what it does with a button; POST unsubscribes. A
 *   POST is also the RFC 8058 one-click unsubscribe mail clients send for `List-Unsubscribe`.
 * - `/email/confirm?token=…`: GET asks, POST confirms a notification address.
 * Only POSTs change anything, so mail scanners that open links don't.
 */

const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
};

const button = (label: string, action: string, primary: boolean, accent: string) =>
  `<form method="post" action="${escapeHtml(action)}" style="margin:16px 0 0"><button type="submit" style="font:inherit;font-weight:600;padding:10px 18px;border-radius:8px;cursor:pointer;${primary ? `border:0;background:${accent};color:#ffffff` : "border:1px solid #d4d4d8;background:transparent;color:inherit"}">${escapeHtml(label)}</button></form>`;

const linkHandler = (path: "unsubscribe" | "confirm") =>
  httpAction(async (ctx, request) => {
    const limited = await limitIp(ctx, request, `email-${path}`);
    if (limited) return limited;
    const url = new URL(request.url);
    const token = url.searchParams.get("token") ?? "";
    const apply = request.method === "POST";
    const { result, brand } = await ctx.runMutation(internal.notificationEmails.openLink, {
      token,
      apply,
      ...(url.searchParams.get("scope") === "all" ? { scope: "all" as const } : {}),
    });
    const messages = emailMessages();
    const pages = messages.pages;
    const self = `${url.pathname}?token=${encodeURIComponent(token)}`;
    const paragraph = (text: string) => `<p style="margin:0 0 4px">${escapeHtml(text)}</p>`;
    const back = `<p style="margin:16px 0 0"><a href="${escapeHtml(studioUrl())}">${escapeHtml(pages.back(brand.productName))}</a></p>`;
    let title: string;
    let body: string;
    if (result.status === "invalid") {
      title = path === "unsubscribe" ? pages.unsubscribeTitle : messages.confirm.heading;
      body = paragraph(pages.invalid);
    } else if (result.status === "unsubscribe") {
      const label = result.scope === "all" ? null : messages.kinds[result.scope].label;
      title = pages.unsubscribeTitle;
      body = result.done
        ? paragraph(pages.unsubscribed(label)) + paragraph(pages.resubscribe) + back
        : paragraph(pages.unsubscribeAsk(label)) +
          (label ? button(pages.unsubscribeOne(label), self, true, brand.accent.light) : "") +
          button(pages.unsubscribeAll, `${self}&scope=all`, label === null, brand.accent.light);
    } else {
      title = result.done ? pages.confirmedTitle : messages.confirm.heading;
      body = result.done
        ? paragraph(pages.confirmed(result.email)) + back
        : paragraph(messages.confirm.body(brand.productName)) +
          button(messages.confirm.action, self, true, brand.accent.light);
    }
    return new Response(renderPage({ brand, title, body }), {
      status: result.status === "invalid" ? 400 : 200,
      headers: HEADERS,
    });
  });

export function registerEmailRoutes(http: HttpRouter): void {
  for (const path of ["unsubscribe", "confirm"] as const) {
    const handler = linkHandler(path);
    http.route({ path: `/email/${path}`, method: "GET", handler });
    http.route({ path: `/email/${path}`, method: "POST", handler });
  }
}
