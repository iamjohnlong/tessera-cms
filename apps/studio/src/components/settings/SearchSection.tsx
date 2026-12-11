import { t } from "~/i18n";
import { useWorkspace } from "~/lib/workspace";
import { ExternalSearchCard } from "./ExternalSearchCard";
import { SettingsSection } from "./parts";
import { SemanticSearchCard } from "./SemanticSearchCard";

/** Settings → Search: semantic search (AI-06) and external search engines (SRCH-03). */
export function SearchSection() {
  const workspace = useWorkspace();
  return (
    <SettingsSection
      id="search"
      title={t("common.search")}
      description={t("searchSection.howSContentIsFoundBeyond", {
        displayName: workspace().environment.displayName,
      })}
    >
      <SemanticSearchCard />
      <ExternalSearchCard
        environmentId={workspace().environment._id}
        projectSlug={workspace().project.slug}
      />
    </SettingsSection>
  );
}
