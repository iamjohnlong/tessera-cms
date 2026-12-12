import { createFileRoute, Link, useLocation } from "@tanstack/solid-router";
import {
  Badge,
  Icon,
  type IconName,
  ListSkeleton,
  Page,
  PageHeader,
  Skeleton,
} from "@tessera-cms/ui";
import { createEffect, For, Loading, Match, Show, Switch } from "solid-js";
import { z } from "zod";
import { AgentsSection } from "~/components/agents/AgentsSection";
import { AiSection } from "~/components/settings/AiSection";
import { ApiTokensSection } from "~/components/settings/ApiTokensSection";
import { AppearanceSection } from "~/components/settings/AppearanceSection";
import { AppsSection } from "~/components/settings/AppsSection";
import { AssetsSection } from "~/components/settings/AssetsSection";
import { AuditSection } from "~/components/settings/AuditSection";
import { BrandKitSection } from "~/components/settings/BrandKitSection";
import { DataExportSection } from "~/components/settings/DataExportSection";
import { DeliverySection } from "~/components/settings/DeliverySection";
import { FreezeSection } from "~/components/settings/FreezeSection";
import { GeneralSection } from "~/components/settings/GeneralSection";
import { HealthSection } from "~/components/settings/HealthSection";
import { LocalesSection } from "~/components/settings/LocalesSection";
import { MembersSection } from "~/components/settings/MembersSection";
import { PersistedQueriesSection } from "~/components/settings/PersistedQueriesSection";
import { PreviewSection } from "~/components/settings/PreviewSection";
import { PublicApiSection } from "~/components/settings/PublicApiSection";
import { RemoteSourcesSection } from "~/components/settings/RemoteSourcesSection";
import { RolesSection } from "~/components/settings/RolesSection";
import { SearchSection } from "~/components/settings/SearchSection";
import { SegmentsSection } from "~/components/settings/SegmentsSection";
import { StagesSection } from "~/components/settings/StagesSection";
import { TransferSection } from "~/components/settings/TransferSection";
import { TranslationsSection } from "~/components/settings/TranslationsSection";
import { UsageSection } from "~/components/settings/UsageSection";
import { ValidatorsSection } from "~/components/settings/ValidatorsSection";
import { WebhooksSection } from "~/components/settings/WebhooksSection";
import { WorkflowsSection } from "~/components/settings/WorkflowsSection";
import { t } from "~/i18n";
import { useWorkspace } from "~/lib/workspace";

const SECTION_IDS = [
  "general",
  "locales",
  "brand-kit",
  "stages",
  "content-freeze",
  "workflows",
  "previews",
  "members",
  "roles",
  "api-tokens",
  "webhooks",
  "remote-sources",
  "delivery",
  "search",
  "public-api",
  "persisted-queries",
  "audit-log",
  "import-export",
  "ai",
  "usage",
  "ai-agents",
  "appearance",
  "apps",
  "data-export",
  "health",
  "segments",
  "validators",
  "assets",
  "translations",
] as const;
type SectionId = (typeof SECTION_IDS)[number];

/** The settings sections in nav order; `permission` hides a section from those without it. */
const SECTIONS: {
  id: SectionId;
  label: string;
  icon: IconName;
  group: string;
  permission?: string;
}[] = [
  {
    id: "general",
    get label() {
      return t("settings.general");
    },
    icon: "settings",
    get group() {
      return t("common.project");
    },
  },
  {
    id: "locales",
    get label() {
      return t("common.locales");
    },
    icon: "globe",
    get group() {
      return t("common.project");
    },
    permission: "settings:read",
  },
  // Translation files, memory and connectors (components/settings/TranslationsSection.tsx).
  {
    id: "translations",
    get label() {
      return t("common.translations");
    },
    icon: "type",
    get group() {
      return t("common.project");
    },
  },
  {
    id: "stages",
    get label() {
      return t("common.stages");
    },
    icon: "layers",
    get group() {
      return t("common.project");
    },
    permission: "settings:read",
  },
  // AI budgets and limits (components/settings/AiSection.tsx).
  {
    id: "ai",
    get label() {
      return t("settings.ai");
    },
    icon: "sparkles",
    get group() {
      return t("common.project");
    },
    permission: "settings:read",
  },
  // Studio theming (components/settings/AppearanceSection.tsx, docs/THEMING.md).
  {
    id: "appearance",
    get label() {
      return t("common.appearance");
    },
    icon: "sun",
    get group() {
      return t("common.project");
    },
    permission: "settings:read",
  },
  // Asset storage, limits and photo locations (components/settings/AssetsSection.tsx).
  {
    id: "assets",
    get label() {
      return t("common.assets");
    },
    icon: "image",
    get group() {
      return t("common.project");
    },
    permission: "settings:read",
  },
  {
    id: "brand-kit",
    get label() {
      return t("settings.brandKit");
    },
    icon: "type",
    get group() {
      return t("common.content");
    },
    permission: "settings:read",
  },
  {
    id: "workflows",
    get label() {
      return t("settings.workflows");
    },
    icon: "gitBranch",
    get group() {
      return t("common.content");
    },
    permission: "settings:read",
  },
  // Content agents (components/agents/AgentsSection.tsx, docs/AGENTS.md).
  {
    id: "ai-agents",
    get label() {
      return t("settings.aiAgents");
    },
    icon: "sparkles",
    get group() {
      return t("common.content");
    },
    permission: "settings:read",
  },
  {
    id: "content-freeze",
    get label() {
      return t("common.contentFreeze");
    },
    icon: "snowflake",
    get group() {
      return t("common.content");
    },
    permission: "settings:read",
  },
  {
    id: "previews",
    get label() {
      return t("settings.previews");
    },
    icon: "eye",
    get group() {
      return t("common.content");
    },
    permission: "settings:read",
  },
  // Custom validators (components/settings/ValidatorsSection.tsx, docs/CUSTOM-VALIDATORS.md).
  {
    id: "validators",
    get label() {
      return t("common.validators");
    },
    icon: "shield",
    get group() {
      return t("common.content");
    },
  },
  // Segments and the variant limit (components/settings/SegmentsSection.tsx, docs/VARIANTS.md).
  {
    id: "segments",
    get label() {
      return t("common.segments");
    },
    icon: "users",
    get group() {
      return t("common.content");
    },
  },
  {
    id: "members",
    get label() {
      return t("common.members");
    },
    icon: "users",
    get group() {
      return t("common.access");
    },
  },
  {
    id: "roles",
    get label() {
      return t("common.roles");
    },
    icon: "shield",
    get group() {
      return t("common.access");
    },
    permission: "settings:read",
  },
  {
    id: "api-tokens",
    get label() {
      return t("common.apiTokens");
    },
    icon: "key",
    get group() {
      return t("common.access");
    },
    permission: "settings:read",
  },
  {
    id: "public-api",
    get label() {
      return t("settings.publicApi");
    },
    icon: "link",
    get group() {
      return t("common.access");
    },
    permission: "settings:read",
  },
  {
    id: "persisted-queries",
    get label() {
      return t("settings.persistedQueries");
    },
    icon: "braces",
    get group() {
      return t("common.access");
    },
    permission: "settings:read",
  },
  {
    id: "webhooks",
    get label() {
      return t("settings.webhooks");
    },
    icon: "zap",
    get group() {
      return t("settings.integrations");
    },
    permission: "settings:read",
  },
  {
    id: "remote-sources",
    get label() {
      return t("settings.remoteSources");
    },
    icon: "database",
    get group() {
      return t("settings.integrations");
    },
    permission: "settings:read",
  },
  {
    id: "delivery",
    get label() {
      return t("common.delivery");
    },
    icon: "globe",
    get group() {
      return t("settings.integrations");
    },
    permission: "settings:read",
  },
  {
    id: "search",
    get label() {
      return t("common.search");
    },
    icon: "search",
    get group() {
      return t("settings.integrations");
    },
    permission: "settings:read",
  },
  {
    id: "import-export",
    get label() {
      return t("settings.importExport");
    },
    icon: "upload",
    get group() {
      return t("settings.integrations");
    },
    permission: "content:read",
  },
  // Warehouse export (components/settings/DataExportSection.tsx, docs/DATA-EXPORT.md).
  {
    id: "data-export",
    get label() {
      return t("settings.dataExport");
    },
    icon: "database",
    get group() {
      return t("settings.integrations");
    },
    permission: "settings:read",
  },
  // Apps (components/settings/AppsSection.tsx, docs/APPS.md).
  {
    id: "apps",
    get label() {
      return t("common.apps");
    },
    icon: "appWindow",
    get group() {
      return t("settings.integrations");
    },
    permission: "settings:read",
  },
  {
    id: "audit-log",
    get label() {
      return t("settings.auditLog");
    },
    icon: "history",
    get group() {
      return t("settings.monitoring");
    },
    permission: "audit:read",
  },
  // Usage dashboard (components/settings/UsageSection.tsx).
  {
    id: "usage",
    get label() {
      return t("settings.usage");
    },
    icon: "zap",
    get group() {
      return t("settings.monitoring");
    },
    permission: "settings:read",
  },
  // Background job health (components/settings/HealthSection.tsx, docs/OBSERVABILITY.md).
  {
    id: "health",
    get label() {
      return t("settings.health");
    },
    icon: "circleCheck",
    get group() {
      return t("settings.monitoring");
    },
    permission: "settings:read",
  },
];

/** `section` picks the section shown; without it, a `#section` hash does (older links). */
const searchSchema = z.object({ section: z.enum(SECTION_IDS).optional().catch(undefined) });

export const Route = createFileRoute("/_authed/projects/$slug/settings")({
  ssr: false,
  validateSearch: searchSchema,
  component: SettingsPage,
});

/**
 * The section nav is a column beside the content once the page is 48rem wide, a scrolling tab
 * row above it when narrower. It follows the page's width (`@container/settings`), not the
 * window's, so the open sidebar or Copilot panel can't squeeze the two columns.
 */
const NAV_ITEM_CLASS =
  "group/nav inline-flex items-center gap-2 border-b-2 border-transparent px-0.5 pb-2.5 text-sm whitespace-nowrap text-muted transition-colors hover:text-ink aria-[current=page]:border-brand aria-[current=page]:font-medium aria-[current=page]:text-ink @3xl/settings:flex @3xl/settings:rounded-md @3xl/settings:border-b-0 @3xl/settings:px-2.5 @3xl/settings:py-1.5 @3xl/settings:hover:bg-slate-100 @3xl/settings:aria-[current=page]:bg-slate-100 dark:@3xl/settings:hover:bg-white/5 dark:@3xl/settings:aria-[current=page]:bg-white/[0.07]";

function SettingsPage() {
  const workspace = useWorkspace();
  const params = Route.useParams();
  const search = Route.useSearch();
  const location = useLocation();
  const sections = () =>
    SECTIONS.filter(
      (section) =>
        !section.permission || workspace().permissions.some((held) => held === section.permission),
    );
  const active = (): SectionId => {
    const hash = location().hash.replace(/^#/, "");
    const wanted = search().section ?? SECTION_IDS.find((id) => id === hash);
    return sections().find((section) => section.id === wanted)?.id ?? "general";
  };
  let navList: HTMLUListElement | undefined;
  let content: HTMLDivElement | undefined;

  // The nav scrolls itself, never the page, when it doesn't fit: a tab row on narrow pages keeps
  // the current section centred; a list taller than the window on wide ones brings it into view
  // if it's outside. A section opened while the page is scrolled past its heading scrolls back
  // so the heading shows below the top bar (`scroll-mt-16`).
  createEffect(active, () => {
    const current = navList?.querySelector('[aria-current="page"]');
    if (!navList || !current) return;
    const item = current.getBoundingClientRect();
    const list = navList.getBoundingClientRect();
    if (navList.scrollWidth > navList.clientWidth)
      navList.scrollLeft += item.left - list.left - (list.width - item.width) / 2;
    else if (item.top < list.top || item.bottom > list.bottom)
      navList.scrollTop += item.top - list.top - (list.height - item.height) / 2;
    if (content && content.getBoundingClientRect().top < list.top)
      content.scrollIntoView({ block: "start" });
  });

  return (
    <Page width="wide">
      <PageHeader
        title={t("common.settings")}
        description={t("settings.configureItsLocalesPreviewsPeopleAnd", {
          name: workspace().project.name,
        })}
        meta={
          <Badge>
            <Icon name="gitBranch" class="size-3" />
            {workspace().environment.displayName}
          </Badge>
        }
      />
      <div class="@container/settings">
        <div class="flex flex-col gap-6 @3xl/settings:flex-row @3xl/settings:items-start @3xl/settings:gap-10">
          <nav
            aria-label={t("settings.settingsSections")}
            class="-mx-5 border-b border-line sm:-mx-8 @3xl/settings:sticky @3xl/settings:top-16 @3xl/settings:mx-0 @3xl/settings:w-48 @3xl/settings:shrink-0 @3xl/settings:border-b-0"
          >
            <ul
              ref={(element) => {
                navList = element;
              }}
              class="scroll-fade-x flex gap-5 overflow-x-auto overscroll-x-contain px-5 [scrollbar-width:none] sm:px-8 @3xl/settings:-mx-1 @3xl/settings:max-h-[calc(100svh-11rem)] @3xl/settings:animate-none @3xl/settings:flex-col @3xl/settings:gap-0.5 @3xl/settings:overflow-x-hidden @3xl/settings:overflow-y-auto @3xl/settings:overscroll-y-contain @3xl/settings:p-1 @3xl/settings:mask-none @3xl/settings:[scrollbar-width:thin]"
            >
              <For each={sections()}>
                {(section, index) => (
                  <>
                    {/* A heading where the group changes; the small-screen tab row stays flat. */}
                    <Show when={sections()[index() - 1]?.group !== section.group}>
                      <li
                        aria-hidden="true"
                        class="hidden px-2.5 pt-4 pb-1 text-[11px] font-medium tracking-wide text-muted uppercase first:pt-0 @3xl/settings:block"
                      >
                        {section.group}
                      </li>
                    </Show>
                    <li class="shrink-0">
                      <Link
                        to="/projects/$slug/settings"
                        params={{ slug: params().slug }}
                        search={(prev) => ({ ...prev, section: section.id })}
                        class={NAV_ITEM_CLASS}
                        aria-current={active() === section.id ? "page" : undefined}
                      >
                        <Icon
                          name={section.icon}
                          class="size-4 shrink-0 group-aria-[current=page]/nav:text-brand"
                        />
                        {section.label}
                      </Link>
                    </li>
                  </>
                )}
              </For>
            </ul>
          </nav>
          <div
            ref={(element) => {
              content = element;
            }}
            class="min-w-0 flex-1 scroll-mt-16"
          >
            {/* A section loads in place: the header and nav stay, and choosing another section
              shows its outline at once instead of keeping the previous one up. */}
            <Loading
              on={active()}
              fallback={
                <SectionSkeleton
                  title={sections().find((section) => section.id === active())?.label ?? ""}
                />
              }
            >
              <Switch>
                <Match when={active() === "general"}>
                  <GeneralSection />
                </Match>
                <Match when={active() === "locales"}>
                  <LocalesSection />
                </Match>
                <Match when={active() === "translations"}>
                  <TranslationsSection />
                </Match>
                <Match when={active() === "brand-kit"}>
                  <BrandKitSection />
                </Match>
                <Match when={active() === "stages"}>
                  <StagesSection />
                </Match>
                <Match when={active() === "previews"}>
                  <PreviewSection />
                </Match>
                <Match when={active() === "members"}>
                  <MembersSection />
                </Match>
                <Match when={active() === "roles"}>
                  <RolesSection />
                </Match>
                <Match when={active() === "api-tokens"}>
                  <ApiTokensSection />
                </Match>
                <Match when={active() === "webhooks"}>
                  <WebhooksSection />
                </Match>
                <Match when={active() === "remote-sources"}>
                  <RemoteSourcesSection />
                </Match>
                <Match when={active() === "delivery"}>
                  <DeliverySection />
                </Match>
                <Match when={active() === "search"}>
                  <SearchSection />
                </Match>
                <Match when={active() === "public-api"}>
                  <PublicApiSection />
                </Match>
                <Match when={active() === "persisted-queries"}>
                  <PersistedQueriesSection />
                </Match>
                <Match when={active() === "audit-log"}>
                  <AuditSection />
                </Match>
                <Match when={active() === "import-export"}>
                  <TransferSection />
                </Match>
                <Match when={active() === "content-freeze"}>
                  <FreezeSection />
                </Match>
                <Match when={active() === "workflows"}>
                  <WorkflowsSection />
                </Match>
                <Match when={active() === "ai-agents"}>
                  <AgentsSection />
                </Match>
                <Match when={active() === "ai"}>
                  <AiSection />
                </Match>
                <Match when={active() === "usage"}>
                  <UsageSection />
                </Match>
                <Match when={active() === "appearance"}>
                  <AppearanceSection />
                </Match>
                <Match when={active() === "apps"}>
                  <AppsSection />
                </Match>
                <Match when={active() === "data-export"}>
                  <DataExportSection />
                </Match>
                <Match when={active() === "health"}>
                  <HealthSection />
                </Match>
                <Match when={active() === "segments"}>
                  <SegmentsSection />
                </Match>
                <Match when={active() === "validators"}>
                  <ValidatorsSection />
                </Match>
                <Match when={active() === "assets"}>
                  <AssetsSection />
                </Match>
              </Switch>
            </Loading>
          </div>
        </div>
      </div>
    </Page>
  );
}

/**
 * A settings section while it loads, laid out like `SettingsSection`: its heading (the nav
 * label), its description, then a card with a heading and a few rows.
 */
function SectionSkeleton(props: { title: string }) {
  return (
    <div role="status" class="flex flex-col gap-5">
      <span class="sr-only">{t("common.loading")}</span>
      <div class="flex min-w-0 flex-col gap-1">
        <h2 class="text-lg leading-7 font-semibold tracking-tight">{props.title}</h2>
        <div class="flex max-w-2xl flex-col">
          <Skeleton class="my-0.75 h-3.5 w-full" />
          <Skeleton class="my-0.75 h-3.5 w-2/3" />
        </div>
      </div>
      <div class="overflow-hidden rounded-xl border border-line bg-surface shadow-xs">
        <div class="flex flex-col gap-1.5 border-b border-line px-5 py-4">
          <Skeleton class="my-0.5 h-4 w-32" />
          <Skeleton class="my-0.5 h-3.5 w-72 max-w-full" />
        </div>
        <ListSkeleton rows={4} leading="none" />
      </div>
    </div>
  );
}
