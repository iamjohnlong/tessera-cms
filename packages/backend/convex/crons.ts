import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("purge expired preview tokens", { hours: 1 }, internal.previews.purgeExpired, {});
crons.interval("purge stale presence", { minutes: 5 }, internal.presence.purgeStale, {});
crons.interval("purge expired invitations", { hours: 24 }, internal.invitations.purgeExpired, {});
crons.interval(
  "purge old webhook deliveries",
  { hours: 24 },
  internal.webhooks.purgeOldDeliveries,
  {},
);

export default crons;
