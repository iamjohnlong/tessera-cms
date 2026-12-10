import { MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { fail } from "./errors";
import { notify } from "./notify";

/**
 * AI budgets (AI-08, docs/USAGE.md). Budgets count tokens (input + output, as the provider
 * reports them) in UTC periods:
 * - the project's monthly budget (`project`, per month);
 * - each person's daily cap (`user:<id>`, per day);
 * - each content agent's monthly cap (`feature:agent:<key>`, per month).
 * A call is refused when a total it counts against has reached its limit; the call that crosses
 * a limit still finishes, so a period can end slightly over. Requests per person per minute go
 * through the rate limiter.
 */

export const utcDay = (time: number) => new Date(time).toISOString().slice(0, 10);
export const utcMonth = (time: number) => new Date(time).toISOString().slice(0, 7);

/** Midnight UTC after `time`. */
export function nextDayStart(time: number): number {
  const date = new Date(time);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
}

/** The first of the next month, UTC. */
export function nextMonthStart(time: number): number {
  const date = new Date(time);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

/** Requests per person per minute when the project doesn't set it: TESSERA_AI_RATE_LIMIT_USER. */
export function defaultUserPerMinute(): number {
  const raw = process.env.TESSERA_AI_RATE_LIMIT_USER;
  const value = raw === undefined || raw.trim() === "" ? Number.NaN : Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : 20;
}

/** Who and what a call counts against. */
export interface AiScope {
  projectId: Id<"projects">;
  userId?: string;
  feature: string;
}

export async function budgetOf(
  ctx: QueryCtx,
  projectId: Id<"projects">,
): Promise<Doc<"aiBudgets"> | null> {
  return await ctx.db
    .query("aiBudgets")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .unique();
}

export async function totalRow(
  ctx: QueryCtx,
  projectId: Id<"projects">,
  period: string,
  scope: string,
): Promise<Doc<"aiUsageTotals"> | null> {
  return await ctx.db
    .query("aiUsageTotals")
    .withIndex("by_scope", (q) =>
      q.eq("projectId", projectId).eq("period", period).eq("scope", scope),
    )
    .unique();
}

/** `1234567` → `1,234,567`, without relying on Intl in the Convex runtime. */
const tokens = (count: number) => String(Math.round(count)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/**
 * Fails with BUDGET_EXCEEDED when a budget the call counts against is used up. The message says
 * which budget and when it resets; `details` carries the same for the Studio.
 */
export async function assertWithinBudget(ctx: QueryCtx, use: AiScope, now = Date.now()) {
  const budget = await budgetOf(ctx, use.projectId);
  if (!budget) return;
  const month = utcMonth(now);
  const checks: {
    scope: "project" | "user" | "agent";
    limit: number | undefined;
    period: string;
    key: string;
    resetsAt: number;
    message: (used: number, limit: number) => string;
  }[] = [
    {
      scope: "project",
      limit: budget.monthlyTokens,
      period: month,
      key: "project",
      resetsAt: nextMonthStart(now),
      message: (used, limit) =>
        `This project has used its monthly AI budget (${tokens(used)} of ${tokens(limit)} tokens). It resets on ${new Date(nextMonthStart(now)).toISOString().slice(0, 10)} (UTC); a project admin can raise it in Settings → AI.`,
    },
    {
      scope: "user",
      limit: use.userId ? budget.userDailyTokens : undefined,
      period: utcDay(now),
      key: `user:${use.userId}`,
      resetsAt: nextDayStart(now),
      message: (used, limit) =>
        `You've used your daily AI allowance in this project (${tokens(used)} of ${tokens(limit)} tokens). It resets at midnight UTC.`,
    },
    {
      scope: "agent",
      limit: use.feature.startsWith("agent:") ? budget.agentMonthlyTokens : undefined,
      period: month,
      key: `feature:${use.feature}`,
      resetsAt: nextMonthStart(now),
      message: (used, limit) =>
        `This agent has used its monthly AI budget (${tokens(used)} of ${tokens(limit)} tokens). It resets on ${new Date(nextMonthStart(now)).toISOString().slice(0, 10)} (UTC).`,
    },
  ];
  for (const check of checks) {
    if (check.limit === undefined) continue;
    const used = (await totalRow(ctx, use.projectId, check.period, check.key))?.tokens ?? 0;
    if (used >= check.limit) {
      fail("BUDGET_EXCEEDED", check.message(used, check.limit), {
        scope: check.scope,
        limit: check.limit,
        used,
        resetsAt: check.resetsAt,
      });
    }
  }
}

const rateLimiter = new RateLimiter(components.rateLimiter);

/** Counts one AI request against the person's per-minute limit; fails with RATE_LIMITED. */
export async function limitAiRequest(ctx: MutationCtx, use: AiScope, now = Date.now()) {
  if (!use.userId) return;
  const budget = await budgetOf(ctx, use.projectId);
  const perMinute = budget?.userPerMinute ?? defaultUserPerMinute();
  if (perMinute === 0) return;
  const status = await rateLimiter.limit(ctx, "aiUser", {
    key: `${use.projectId}:${use.userId}`,
    config: { kind: "token bucket", rate: perMinute, period: MINUTE, capacity: perMinute },
  });
  if (!status.ok) {
    const seconds = Math.max(1, Math.ceil(status.retryAfter / 1000));
    fail("RATE_LIMITED", `Too many AI requests: try again in ${seconds} seconds.`, {
      scope: "rate",
      retryAfterMs: status.retryAfter,
      resetsAt: now + status.retryAfter,
    });
  }
}

async function addTotal(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  period: string,
  scope: string,
  count: number,
): Promise<{ before: number; after: number }> {
  const row = await totalRow(ctx, projectId, period, scope);
  const before = row?.tokens ?? 0;
  if (row) await ctx.db.patch(row._id, { tokens: before + count });
  else await ctx.db.insert("aiUsageTotals", { projectId, period, scope, tokens: count });
  return { before, after: before + count };
}

/** The share of the monthly budget at which project owners are warned. */
export const WARNING_SHARE = 0.8;

/**
 * Adds a call's tokens to the totals the budgets read, and warns the project's owners (an in-app
 * notification) the first time a month's usage reaches 80% of the monthly budget.
 */
export async function countTokens(ctx: MutationCtx, use: AiScope, count: number, now = Date.now()) {
  if (count <= 0) return;
  const month = utcMonth(now);
  const project = await addTotal(ctx, use.projectId, month, "project", count);
  if (use.userId) await addTotal(ctx, use.projectId, utcDay(now), `user:${use.userId}`, count);
  if (use.feature.startsWith("agent:")) {
    await addTotal(ctx, use.projectId, month, `feature:${use.feature}`, count);
  }
  const budget = await budgetOf(ctx, use.projectId);
  const limit = budget?.monthlyTokens;
  if (!budget || !limit || budget.warnedMonth === month) return;
  if (project.after < limit * WARNING_SHARE) return;
  await ctx.db.patch(budget._id, { warnedMonth: month });
  const percent = Math.min(100, Math.floor((project.after / limit) * 100));
  const message = `AI usage reached ${percent}% of this project's monthly budget (${tokens(project.after)} of ${tokens(limit)} tokens). AI features stop when it's used up; it resets on ${new Date(nextMonthStart(now)).toISOString().slice(0, 10)} (UTC).`;
  const members = await ctx.db
    .query("projectMembers")
    .withIndex("by_project_user", (q) => q.eq("projectId", use.projectId))
    .collect();
  for (const member of members) {
    const role = await ctx.db.get(member.roleId);
    if (role?.key !== "owner") continue;
    await notify(ctx, {
      userId: member.userId,
      projectId: use.projectId,
      kind: "aiBudget",
      message,
      actorId: member.userId,
    });
  }
}
