import { createFileRoute, Link, useLocation } from "@tanstack/solid-router";
import { Badge, Icon, type IconName, Page, PageHeader } from "@tessera/ui";
import { createEffect, For, Match, Switch } from "solid-js";
import { z } from "zod";
import { ApiTokensSection } from "~/components/settings/ApiTokensSection";
import { AuditSection } from "~/components/settings/AuditSection";
import { FreezeSection } from "~/components/settings/FreezeSection";
import { GeneralSection } from "~/components/settings/GeneralSection";
import { LocalesSection } from "~/components/settings/LocalesSection";
import { MembersSection } from "~/components/settings/MembersSection";
import { PreviewSection } from "~/components/settings/PreviewSection";
import { PublicApiSection } from "~/components/settings/PublicApiSection";
import { RolesSection } from "~/components/settings/RolesSection";
import { StagesSection } from "~/components/settings/StagesSection";
import { TransferSection } from "~/components/settings/TransferSection";
import { WebhooksSection } from "~/components/settings/WebhooksSection";
import { useWorkspace } from "~/lib/workspace";

const SECTION_IDS = [
  "general",
  "locales",
  "stages",
  "content-freeze",
  "previews",
  "members",
  "roles",
  "api-tokens",
  "webhooks",
  "public-api",
  "audit-log",
  "import-export",
] as const;
type SectionId = (typeof SECTION_IDS)[number];

/** The settings sections in nav order; `permission` hides a section from those without it. */
const SECTIONS: { id: SectionId; label: string; icon: IconName; permission?: string }[] = [
  { id: "general", label: "General", icon: "settings" },
  { id: "locales", label: "Locales", icon: "globe", permission: "settings:read" },
  { id: "stages", label: "Stages", icon: "layers", permission: "settings:read" },
  { id: "content-freeze", label: "Content freeze", icon: "snowflake", permission: "settings:read" },
  { id: "previews", label: "Previews", icon: "eye", permission: "settings:read" },
  { id: "members", label: "Members", icon: "users" },
  { id: "roles", label: "Roles", icon: "shield", permission: "settings:read" },
  { id: "api-tokens", label: "API tokens", icon: "key", permission: "settings:read" },
  { id: "webhooks", label: "Webhooks", icon: "zap", permission: "settings:read" },
  { id: "public-api", label: "Public API", icon: "link", permission: "settings:read" },
  { id: "audit-log", label: "Audit log", icon: "history", permission: "audit:read" },
  { id: "import-export", label: "Import & export", icon: "upload", permission: "content:read" },
];

/** `section` picks the section shown; without it, a `#section` hash does (older links). */
const searchSchema = z.object({ section: z.enum(SECTION_IDS).optional().catch(undefined) });

export const Route = createFileRoute("/_authed/projects/$slug/settings")({
  ssr: false,
  validateSearch: searchSchema,
  component: SettingsPage,
});

const NAV_ITEM_CLASS =
  "group/nav inline-flex items-center gap-2 border-b-2 border-transparent px-0.5 pb-2.5 text-sm whitespace-nowrap text-muted transition-colors hover:text-ink aria-[current=page]:border-brand aria-[current=page]:font-medium aria-[current=page]:text-ink md:flex md:rounded-md md:border-b-0 md:px-2.5 md:py-1.5 md:hover:bg-slate-100 md:aria-[current=page]:bg-slate-100 dark:md:hover:bg-white/5 dark:md:aria-[current=page]:bg-white/[0.07]";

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

  // On small screens the nav is a scrolling tab row: keep the current tab in view.
  createEffect(active, () => {
    const current = navList?.querySelector('[aria-current="page"]');
    if (!navList || !current || navList.scrollWidth <= navList.clientWidth) return;
    const offset = current.getBoundingClientRect().left - navList.getBoundingClientRect().left;
    navList.scrollLeft += offset - 20;
  });

  return (
    <Page width="wide">
      <PageHeader
        title="Settings"
        description={`Configure ${workspace().project.name}: its locales, previews, people and API access.`}
        meta={
          <Badge>
            <Icon name="gitBranch" class="size-3" />
            {workspace().environment.displayName}
          </Badge>
        }
      />
      <div class="flex flex-col gap-6 md:flex-row md:items-start md:gap-10">
        <nav
          aria-label="Settings sections"
          class="-mx-5 border-b border-line px-5 sm:-mx-8 sm:px-8 md:sticky md:top-16 md:mx-0 md:w-48 md:shrink-0 md:border-b-0 md:px-0"
        >
          <ul
            ref={(element) => {
              navList = element;
            }}
            class="flex gap-5 overflow-x-auto [scrollbar-width:none] md:flex-col md:gap-0.5 md:overflow-visible"
          >
            <For each={sections()}>
              {(section) => (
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
              )}
            </For>
          </ul>
        </nav>
        <div class="min-w-0 flex-1">
          <Switch>
            <Match when={active() === "general"}>
              <GeneralSection />
            </Match>
            <Match when={active() === "locales"}>
              <LocalesSection />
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
            <Match when={active() === "public-api"}>
              <PublicApiSection />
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
          </Switch>
        </div>
      </div>
    </Page>
  );
}
