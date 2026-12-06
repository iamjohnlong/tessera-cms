import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("purge expired preview tokens", { hours: 1 }, internal.previews.purgeExpired, {});

export default crons;
