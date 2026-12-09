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
      title="Search"
      description={`How ${workspace().environment.displayName}'s content is found beyond full-text search: by meaning, with embeddings, and in external search engines fed by the change feed.`}
    >
      <SemanticSearchCard />
      <ExternalSearchCard
        environmentId={workspace().environment._id}
        projectSlug={workspace().project.slug}
      />
    </SettingsSection>
  );
}
