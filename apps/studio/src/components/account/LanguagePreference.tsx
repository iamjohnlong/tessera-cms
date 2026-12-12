import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Card, SelectField } from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createEffect, createSignal, onSettled } from "solid-js";
import { LANGUAGES, type LanguageChoice, setLanguage, storedLanguage, t } from "~/i18n";
import { isLanguageCode, matchLanguage } from "~/i18n/languages";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";

/**
 * Account → Language (ED-14, docs/STUDIO-I18N.md): the Studio's interface language. The choice
 * is applied at once, remembered in this browser and saved with the user.
 */
export function LanguagePreference() {
  const save = useConvexMutation(api.preferences.setLanguage);
  const [choice, setChoice] = createSignal<LanguageChoice>("system");
  onSettled(() => {
    setChoice(storedLanguage());
  });

  const options = () => [
    {
      value: "system",
      label: t("account.languageSystem", {
        language: LANGUAGES[matchLanguage(navigator.languages)].name,
      }),
    },
    // Each language under its own name, so it can be found from any other.
    ...Object.entries(LANGUAGES).map(([value, language]) => ({ value, label: language.name })),
  ];

  const choose = (value: string | null) => {
    const next: LanguageChoice = isLanguageCode(value) ? value : "system";
    setChoice(next);
    void setLanguage(next);
    void save({ language: next === "system" ? null : next }).catch((error: unknown) =>
      toast(t("account.languageSaveFailed"), { description: toAppError(error).message }),
    );
  };

  return (
    <Card
      id="language"
      title={t("account.language")}
      description={t("account.languageDescription")}
    >
      <SelectField
        label={t("account.language")}
        value={choice()}
        options={options()}
        onValueChange={choose}
      />
    </Card>
  );
}

/**
 * Applies the language saved with the user when this browser has another (a first sign-in on a
 * new device). Renders nothing.
 */
export function LanguageSync() {
  const preferences = useQuery(() => convexQuery(api.preferences.get, {}));
  createEffect(
    () => preferences.data?.language,
    (saved) => {
      if (isLanguageCode(saved) && saved !== storedLanguage()) void setLanguage(saved);
    },
  );
  return null;
}
