import { ThemeForm } from "~/components/branding/ThemeForm";
import { SettingsSection } from "~/components/settings/parts";
import { t } from "~/i18n";

/** The install's Studio theme (EXT-07, docs/THEMING.md): every project and the sign-in page. */
export function ThemeSection() {
  return (
    <SettingsSection
      id="theme"
      title={t("common.theme")}
      description={t("themeSection.whiteLabelTheStudioYourProduct")}
    >
      <ThemeForm />
    </SettingsSection>
  );
}
