import { ThemeForm } from "~/components/branding/ThemeForm";
import { t } from "~/i18n";
import { useWorkspace } from "~/lib/workspace";
import { SettingsSection } from "./parts";

/** The project's Studio theme (EXT-07, docs/THEMING.md): it overrides the install's here. */
export function AppearanceSection() {
  const workspace = useWorkspace();
  return (
    <SettingsSection
      id="appearance"
      title={t("common.appearance")}
      description={t("appearanceSection.whiteLabelTheStudioForThis")}
    >
      <ThemeForm projectId={workspace().project._id} />
    </SettingsSection>
  );
}
