import { Link, useNavigate } from "@tanstack/solid-router";
import { Icon, RelativeTime, relativeTime } from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import { Show } from "solid-js";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { type AppError, toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

/** The error codes AI budgets and rate limits fail with (convex/lib/aiBudgets.ts). */
const LIMIT_CODES: Record<string, true> = { BUDGET_EXCEEDED: true, RATE_LIMITED: true };

/** When a refused AI call can run again (`details.resetsAt`), if the error says. */
function resetsAtOf(error: AppError): number | null {
  const details = error.details;
  return typeof details === "object" &&
    details !== null &&
    "resetsAt" in details &&
    typeof details.resetsAt === "number"
    ? details.resetsAt
    : null;
}

/**
 * For AI actions that report failures as toasts: `(title, cause)` shows a budget or rate-limit
 * refusal as a warning with when it resets and a link to Settings → AI, and any other error as
 * `title` with its message.
 */
export function useAiErrorToast(): (title: string, cause: unknown) => void {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  return (title, cause) => {
    const error = toAppError(cause);
    if (!LIMIT_CODES[error.code]) {
      toast(title, { description: error.message });
      return;
    }
    const resetsAt = resetsAtOf(error);
    toast(
      error.code === "RATE_LIMITED"
        ? t("aiLimitNotice.slowDownAMoment")
        : t("aiLimitNotice.aiBudgetUsedUp"),
      {
        type: "warning",
        duration: 10_000,
        description: resetsAt
          ? t("aiLimitNotice.availableAgain", {
              message: error.message,
              relativeTime: relativeTime(resetsAt),
            })
          : error.message,
        ...(error.code === "BUDGET_EXCEEDED" && workspace().permissions.includes("settings:read")
          ? {
              action: {
                label: t("aiLimitNotice.aiSettings"),
                onAction: () =>
                  navigate({
                    to: "/projects/$slug/settings",
                    params: { slug: workspace().project.slug },
                    search: (prev) => ({ ...prev, section: "ai" }),
                  }),
              },
            }
          : {}),
      },
    );
  };
}

/**
 * Why an AI feature didn't run. Budget and rate-limit refusals (AI-08) show as a calm notice
 * with when they reset and, for those who can see them, a link to Settings → AI; other errors
 * as a plain message.
 */
export function AiLimitNotice(props: { error: AppError; class?: string }) {
  const workspace = useWorkspace();
  const resetsAt = () => resetsAtOf(props.error);
  return (
    <Show
      when={LIMIT_CODES[props.error.code]}
      fallback={
        <p class={`text-sm text-red-600 dark:text-red-400 ${props.class ?? ""}`} role="alert">
          {props.error.message}
        </p>
      }
    >
      <div
        role="alert"
        class={`flex gap-2.5 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2.5 text-[0.8125rem] leading-5 text-amber-900 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-100 ${props.class ?? ""}`}
      >
        <Icon
          name={props.error.code === "RATE_LIMITED" ? "clock" : "sparkles"}
          class="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-300"
        />
        <div class="flex min-w-0 flex-col gap-1">
          <p class="m-0 font-medium">
            {props.error.code === "RATE_LIMITED"
              ? t("aiLimitNotice.slowDownAMoment")
              : t("aiLimitNotice.aiBudgetUsedUp")}
          </p>
          <p class="m-0 text-amber-800 dark:text-amber-200/90">{props.error.message}</p>
          <p class="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-amber-800/90 dark:text-amber-200/80">
            <Show when={resetsAt()}>
              {(time) => (
                <span>
                  <Trans
                    message="aiLimitNotice.availableAgain2"
                    values={{ relativeTime: <RelativeTime time={time()} class="font-medium" /> }}
                  />
                </span>
              )}
            </Show>
            <Show
              when={
                props.error.code === "BUDGET_EXCEEDED" &&
                workspace().permissions.includes("settings:read")
              }
            >
              <Link
                to="/projects/$slug/settings"
                params={{ slug: workspace().project.slug }}
                search={(prev) => ({ ...prev, section: "ai" })}
                class="font-medium underline underline-offset-2 hover:text-amber-950 dark:hover:text-white"
              >
                {t("aiLimitNotice.aiSettings")}
              </Link>
            </Show>
          </p>
        </div>
      </div>
    </Show>
  );
}
