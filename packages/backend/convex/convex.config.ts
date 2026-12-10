import agent from "@convex-dev/agent/convex.config.js";
import authApple from "@convex-dev/auth/components/apple/convex.config.js";
import authDiscord from "@convex-dev/auth/components/discord/convex.config.js";
import authEmail from "@convex-dev/auth/components/email/convex.config.js";
import authGithub from "@convex-dev/auth/components/github/convex.config.js";
import authGoogle from "@convex-dev/auth/components/google/convex.config.js";
import authPasskey from "@convex-dev/auth/components/passkey/convex.config.js";
import authPassword from "@convex-dev/auth/components/password/convex.config.js";
import authUsername from "@convex-dev/auth/components/username/convex.config.js";
import auth from "@convex-dev/auth/convex.config.js";
import geospatial from "@convex-dev/geospatial/convex.config.js";
import prosemirrorSync from "@convex-dev/prosemirror-sync/convex.config.js";
import r2 from "@convex-dev/r2/convex.config.js";
import rag from "@convex-dev/rag/convex.config.js";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";
import resend from "@convex-dev/resend/convex.config.js";
import { defineApp } from "convex/server";

const app = defineApp();

app.use(auth);
app.use(authPassword);
app.use(authUsername);
app.use(authPasskey);
app.use(authEmail);
app.use(resend);

// The OAuth components declare their credentials as required env vars, and a component's
// required var can't be bound to an optional app var. Every provider is optional (the sign-in
// page shows it only when configured), so the credentials are bound as values: this file is
// evaluated on the deployment at push time, where `process.env` holds the deployment's env
// vars. Changing a credential therefore needs a redeploy (see docs/AUTH.md). Unset → "".
const envValue = (name: string) => process.env[name] ?? "";
app.use(authGithub, {
  httpPrefix: "/oauth/github",
  env: {
    CLIENT_ID: envValue("AUTH_GITHUB_ID"),
    CLIENT_SECRET: envValue("AUTH_GITHUB_SECRET"),
  },
});
app.use(authGoogle, {
  httpPrefix: "/oauth/google",
  env: {
    CLIENT_ID: envValue("AUTH_GOOGLE_ID"),
    CLIENT_SECRET: envValue("AUTH_GOOGLE_SECRET"),
  },
});
app.use(authDiscord, {
  httpPrefix: "/oauth/discord",
  env: {
    CLIENT_ID: envValue("AUTH_DISCORD_ID"),
    CLIENT_SECRET: envValue("AUTH_DISCORD_SECRET"),
  },
});
app.use(authApple, {
  httpPrefix: "/oauth/apple",
  env: {
    CLIENT_ID: envValue("AUTH_APPLE_ID"),
    TEAM_ID: envValue("AUTH_APPLE_TEAM_ID"),
    KEY_ID: envValue("AUTH_APPLE_KEY_ID"),
    PRIVATE_KEY: envValue("AUTH_APPLE_PRIVATE_KEY"),
  },
});
app.use(agent);
app.use(rateLimiter);
// Semantic search: entries' vectors, by environment, stage and locale (lib/semantic.ts).
app.use(rag);
// Rich text co-editing: ProseMirror steps and snapshots (convex/richTextSync.ts).
app.use(prosemirrorSync);
// Geo queries on location fields: their points, by S2 cell (lib/geo.ts, docs/GEO.md).
app.use(geospatial);
// Asset files in Cloudflare R2 or another S3-compatible bucket (lib/assetStorage.ts, AST-01).
// Its credentials are read when it's used, so a deployment without R2 runs without them.
app.use(r2);

export default app;
