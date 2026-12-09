import { ThemeForm } from "~/components/branding/ThemeForm";
import { useWorkspace } from "~/lib/workspace";
import { SettingsSection } from "./parts";

/** The project's Studio theme (EXT-07, docs/THEMING.md): it overrides the install's here. */
export function AppearanceSection() {
  const workspace = useWorkspace();
  return (
    <SettingsSection
      id="appearance"
      title="Appearance"
      description="White-label the Studio for this project. Anything left empty uses the install's theme from the Organization page."
    >
      <ThemeForm projectId={workspace().project._id} />
    </SettingsSection>
  );
}
