# Webhooks

Webhooks send an HTTP `POST` to your service when content changes, for example to rebuild a static site or refresh a search index. Admins (anyone with the "Manage settings" permission) add them per environment under **Settings → Webhooks**.

## Events

| Event                 | When                                                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `entry.create`        | An entry is created                                                                                                                                                |
| `entry.update`        | An entry's draft is saved                                                                                                                                          |
| `entry.publish`       | An entry (or some of its locales) is published to a stage                                                                                                          |
| `entry.unpublish`     | An entry (or some of its locales) is removed from a stage                                                                                                          |
| `entry.delete`        | An entry is deleted                                                                                                                                                |
| `asset.create`        | A file is uploaded or imported (not when it was already there)                                                                                                     |
| `asset.replace`       | An asset's file is replaced (same id and URL); carries both files' SHA-256                                                                                         |
| `asset.delete`        | An asset is deleted                                                                                                                                                |
| `environment.promote` | An [alias](./ENVIRONMENTS.md#aliases-and-promotion) was promoted or rolled back to or from this environment; the payload has `alias: { name, from, to, rollback }` |
| `webhook.test`        | **Send test** in the webhook's deliveries                                                                                                                          |

A webhook can be limited to some **models** and some **stages**. Model and stage filters only apply to entry events; deletes match every stage.

## Requests

Each request is JSON:

```json
{
  "id": "evt_e23df1011fd24ba9ae3da77914c7b70a",
  "type": "entry.publish",
  "createdAt": "2026-12-06T17:36:48.821Z",
  "project": { "id": "kh73…", "slug": "demo" },
  "environment": "main",
  "actor": { "type": "member", "id": "kx72…" },
  "entry": { "id": "j972…", "model": "Post", "stage": "PUBLISHED", "locales": ["de", "en"] },
  "data": { "title": "Roadmap: what's next after 1.0", "slug": "roadmap", "…": "…" }
}
```

- `entry.stage` is the stage the event happened in: `DRAFT` for creates and saves, `null` for deletes.
- `locales` lists the locales the event touched, when it concerns some.
- Asset events carry `asset: { id, fileName, mimeType }` instead of `entry`. `asset.replace` adds `sha256` and `previousSha256` (hex) and `previousFileName` (docs/ASSETS.md).
- `data` is only present when the webhook has **Include entry data** on, and only for create, update and publish. It holds the entry's fields as the Content API returns them, in the event's stage and the default locale, unless the event concerns other locales only. Bodies over 256 KB are sent without `data` and with `"dataTruncated": true`.
- `id` identifies the event. Redeliveries reuse the same body, so use `id` to skip events you've handled.

Headers:

| Header              | Value                                   |
| ------------------- | --------------------------------------- |
| `Tessera-Event`     | the event type                          |
| `Tessera-Delivery`  | the delivery's id                       |
| `Tessera-Signature` | `t=<Unix seconds>,v1=<hex HMAC-SHA256>` |
| `User-Agent`        | `Tessera-Webhooks/1`                    |

## Verifying requests

Every webhook has a signing secret (`whsec_…`), shown under **Edit**, where it can also be rotated. The signature is the HMAC-SHA256 of `"<t>.<raw body>"` with the secret. Check it against the body exactly as it arrived, and reject old timestamps so captured requests can't be replayed. `@tessera/client` does both:

```ts
import { verifyWebhook } from "@tessera/client";

export async function POST(request: Request) {
  const body = await request.text();
  const genuine = await verifyWebhook({
    secret: process.env.TESSERA_WEBHOOK_SECRET ?? "",
    signature: request.headers.get("Tessera-Signature"),
    body,
    // toleranceSeconds: 300 (the default)
  });
  if (!genuine) return new Response("Bad signature", { status: 401 });
  const event = JSON.parse(body);
  // …
  return new Response(null, { status: 204 });
}
```

## Deliveries and retries

A delivery succeeds when the receiver answers with a 2xx status within 10 seconds. Redirects count as failures. Failed deliveries are retried after 30 seconds, 2 minutes, 10 minutes, 1 hour and 6 hours, six attempts in all. After that the delivery is marked failed. Answer quickly and do slow work afterwards.

**Deliveries** on each webhook lists every delivery with its status, attempts, response status, response time, request body and the start of the response. **Redeliver** sends the same body again as a new delivery. Disabling a webhook stops new events, and pending retries fail. Deliveries are kept for 30 days. Deleting a webhook deletes its deliveries.

Events are queued in the same transaction as the change, so a webhook fires only for changes that were saved. Deliveries can arrive out of order when retries are involved; compare `createdAt` if order matters.

## Network

Requests come from the Convex deployment: from your server's address when self-hosted, from Convex's shared addresses on Convex Cloud, which aren't static. If your receiver needs an allowlist, verify the signature instead, or put the receiver behind a gateway that does. Webhook URLs aren't restricted, so admins can point them at addresses inside the deployment's network.
