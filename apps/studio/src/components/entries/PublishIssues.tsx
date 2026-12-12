import { Button, Icon, IconButton } from "@tessera-cms/ui";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { t } from "~/i18n";
import { type AppError, fieldErrorsOf } from "~/lib/errors";
import type { FormErrors } from "~/lib/form";

/**
 * Everything that blocked a publish (PUB-08): the server lists every problem at once, each
 * locale's tagged with it. The fields of the locale on screen show theirs; this panel lists them
 * all, by locale, with a way to open the other locales.
 */

/** One problem (lib/publishIssues.ts in the backend). */
interface PublishIssue {
  path: string;
  message: string;
  locale?: string;
}

// The last failed publish, of an entry or a variant (by its id). The editor remounts for each
// locale, so it's kept out here.
const [lastFailure, setLastFailure] = createSignal<{
  id: string;
  error: AppError;
  issues: PublishIssue[];
} | null>(null);

/** Records a failed publish of entry or variant `id`; `null` (it went through) forgets it. */
export function recordPublishFailure(id: string, error: AppError | null): void {
  const details = error?.code === "VALIDATION_FAILED" ? error.details : undefined;
  const listed =
    typeof details === "object" && details !== null && "errors" in details ? details.errors : [];
  const issues = (Array.isArray(listed) ? listed : []).flatMap((issue: unknown) =>
    typeof issue === "object" &&
    issue !== null &&
    "path" in issue &&
    typeof issue.path === "string" &&
    "message" in issue &&
    typeof issue.message === "string"
      ? [
          {
            path: issue.path,
            message: issue.message,
            ...("locale" in issue && typeof issue.locale === "string"
              ? { locale: issue.locale }
              : {}),
          },
        ]
      : [],
  );
  setLastFailure(error && issues.length > 0 ? { id, error, issues } : null);
}

export function PublishIssues(props: {
  /** The entry's or the variant's id. */
  id: string | undefined;
  locale: string;
  languageOf: (code: string) => string;
  onLocaleChange: (code: string) => void;
  setErrors: (errors: FormErrors) => void;
}) {
  const failure = () => {
    const last = lastFailure();
    return last && last.id === props.id ? last : null;
  };
  // Opened in another locale: its fields show their own problems.
  onSettled(() => {
    const last = failure();
    if (last) props.setErrors(fieldErrorsOf(last.error, props.locale));
  });
  /** Shared values first, then the locale on screen, then the others. */
  const groups = createMemo(() => {
    const byLocale = new Map<string, PublishIssue[]>();
    for (const issue of failure()?.issues ?? []) {
      const key = issue.locale ?? "";
      byLocale.set(key, [...(byLocale.get(key) ?? []), issue]);
    }
    const rank = (key: string) => (key === "" ? 0 : key === props.locale ? 1 : 2);
    return [...byLocale]
      .sort(([a], [b]) => rank(a) - rank(b))
      .map(([locale, issues]) => ({ locale, issues }));
  });
  const count = () => failure()?.issues.length ?? 0;

  return (
    <Show when={count() > 0}>
      <section
        role="alert"
        aria-label={t("publishIssues.problemsThatBlockPublishing")}
        class="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-[0.8125rem] leading-5 text-red-900 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-100"
      >
        <Icon name="triangleAlert" class="mt-0.5 size-4 shrink-0" />
        <div class="min-w-0 flex-1">
          <p class="m-0 font-medium">
            {t("publishIssues.problemsBlockPublishing", { count: count() })}
          </p>
          <For each={groups()}>
            {(group) => (
              <div class="mt-2">
                <div class="flex flex-wrap items-center gap-x-2">
                  <span class="text-xs font-medium opacity-80">
                    {group.locale ? props.languageOf(group.locale) : t("common.allLocales")}
                  </span>
                  <Show when={group.locale !== "" && group.locale !== props.locale}>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => props.onLocaleChange(group.locale)}
                    >
                      {t("publishIssues.open", { language: props.languageOf(group.locale) })}
                    </Button>
                  </Show>
                </div>
                <ul class="m-0 mt-1 flex list-disc flex-col gap-0.5 ps-5">
                  <For each={group.issues}>
                    {(issue) => (
                      <li>
                        {issue.message} <code class="text-xs opacity-70">{issue.path}</code>
                      </li>
                    )}
                  </For>
                </ul>
              </div>
            )}
          </For>
        </div>
        <IconButton
          icon="x"
          label={t("common.dismiss")}
          variant="ghost"
          size="sm"
          onClick={() => setLastFailure(null)}
        />
      </section>
    </Show>
  );
}
