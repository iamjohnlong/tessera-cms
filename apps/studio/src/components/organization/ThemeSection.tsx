import { ThemeForm } from "~/components/branding/ThemeForm";
import { SettingsSection } from "~/components/settings/parts";

/** The install's Studio theme (EXT-07, docs/THEMING.md): every project and the sign-in page. */
export function ThemeSection() {
  return (
    <SettingsSection
      id="theme"
      title="Theme"
      description="White-label the Studio: your product name, logo, favicon and accent colour, on every page and the sign-in page. Projects can override it in their settings."
    >
      <ThemeForm />
    </SettingsSection>
  );
}
