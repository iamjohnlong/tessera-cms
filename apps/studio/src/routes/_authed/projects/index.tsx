import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { slugify } from "@tessera/core";
import {
  Button,
  Card,
  EmptyState,
  FormDrawer,
  Icon,
  Page,
  PageHeader,
  RelativeTime,
  Skeleton,
  TextField,
} from "@tessera/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { z } from "zod";
import { AppShell } from "~/components/shell/AppShell";
import { Breadcrumbs } from "~/components/shell/Breadcrumbs";
import { BrandHeader, ProjectsGroup } from "~/components/shell/navigation";
import { api } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";

export const Route = createFileRoute("/_authed/projects/")({
  ssr: false,
  component: ProjectsPage,
});

/** The backend's count cap (`COUNT_CAP` in convex/dashboard.ts): a count at it reads "500+". */
const COUNT_CAP = 500;

/** Project tiles: a gradient picked from the name, so a project keeps its colour. */
const GRADIENTS = [
  "from-indigo-500 to-violet-600",
  "from-sky-500 to-indigo-600",
  "from-emerald-500 to-teal-600",
  "from-amber-500 to-orange-600",
  "from-rose-500 to-pink-600",
  "from-fuchsia-500 to-purple-600",
];

function ProjectsPage() {
  const projects = useQuery(() => convexQuery(api.projects.list, {}));
  const cards = useQuery(() => convexQuery(api.dashboard.projectCards, {}));
  const me = useQuery(() => convexQuery(api.instance.me, {}));
  const [creating, setCreating] = createSignal(false);
  const canCreate = () => me.data.role === "owner" || me.data.role === "admin";

  return (
    <AppShell
      header={<BrandHeader />}
      navigation={<ProjectsGroup />}
      breadcrumbs={<Breadcrumbs crumbs={[{ label: "Projects" }]} />}
    >
      <Page>
        <Loading fallback={<ProjectsSkeleton />}>
          <PageHeader
            title="Projects"
            description={
              projects.data.length === 1
                ? "1 project in this workspace."
                : `${projects.data.length} projects in this workspace.`
            }
            actions={
              <Show when={canCreate()}>
                <NewProjectDrawer open={creating()} onOpenChange={setCreating} />
              </Show>
            }
          />
          <Show
            when={projects.data.length > 0}
            fallback={
              <Card>
                <EmptyState
                  icon="layers"
                  title="No projects yet"
                  description={
                    canCreate()
                      ? "A project holds its own schema, content, locales and members. Create the first one to start modeling."
                      : "Ask an owner or admin of this workspace to invite you to a project."
                  }
                  action={
                    <Show when={canCreate()}>
                      <Button onClick={() => setCreating(true)}>
                        <Icon name="plus" />
                        Create a project
                      </Button>
                    </Show>
                  }
                />
              </Card>
            }
          >
            <ul aria-label="Projects" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <For each={projects.data}>
                {(project) => {
                  const stats = () => cards.data?.find((card) => card.slug === project.slug);
                  const gradient = () => {
                    let hash = 0;
                    for (const char of project.slug) hash = (hash * 31 + char.charCodeAt(0)) | 0;
                    return GRADIENTS[Math.abs(hash) % GRADIENTS.length];
                  };
                  return (
                    <li class="group relative flex flex-col rounded-xl border border-line bg-surface shadow-xs transition-[border-color,box-shadow] hover:border-zinc-300 hover:shadow-sm dark:hover:border-zinc-700">
                      <div class="flex items-start gap-3 p-5 pb-4">
                        <span
                          aria-hidden="true"
                          class={`flex size-10 shrink-0 items-center justify-center rounded-xl bg-linear-to-br text-base font-semibold text-white uppercase shadow-sm ring-1 ring-white/20 ring-inset ${gradient()}`}
                        >
                          {project.name.trim().charAt(0)}
                        </span>
                        <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                          <Link
                            to="/projects/$slug"
                            params={{ slug: project.slug }}
                            search={{ env: "main" }}
                            class="truncate rounded-sm font-semibold after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-brand"
                          >
                            {project.name}
                          </Link>
                          <span class="truncate font-mono text-xs text-muted">{project.slug}</span>
                        </div>
                        <Icon
                          name="arrowRight"
                          class="mt-1 size-4 shrink-0 -translate-x-1 text-muted opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100"
                        />
                      </div>
                      <Show when={project.description}>
                        <p class="-mt-1 line-clamp-2 px-5 pb-4 text-[0.8125rem] text-muted">
                          {project.description}
                        </p>
                      </Show>
                      <Show
                        when={stats()}
                        fallback={
                          <div class="mt-auto flex gap-6 border-t border-line px-5 py-3.5">
                            <Skeleton class="h-8 w-12 opacity-20" />
                            <Skeleton class="h-8 w-12 opacity-20" />
                            <Skeleton class="h-8 w-12 opacity-20" />
                          </div>
                        }
                      >
                        {(card) => (
                          <>
                            <dl class="mt-auto grid grid-cols-3 border-t border-line px-5 py-3.5">
                              <For
                                each={[
                                  ["Models", card().models],
                                  ["Entries", card().entries],
                                  ["Locales", card().locales],
                                ]}
                              >
                                {([label, count]) => (
                                  <div class="flex flex-col-reverse gap-0.5">
                                    <dt class="text-xs text-muted">{label}</dt>
                                    <dd class="text-base font-semibold tabular-nums">
                                      {Number(count) >= COUNT_CAP ? `${COUNT_CAP}+` : count}
                                    </dd>
                                  </div>
                                )}
                              </For>
                            </dl>
                            <div class="flex items-center justify-between gap-3 border-t border-line px-5 py-2.5 text-xs text-muted">
                              <span class="flex min-w-0 items-center gap-3">
                                <span class="inline-flex items-center gap-1.5">
                                  <Icon name="users" class="size-3.5" />
                                  {card().members}
                                  <span class="sr-only">
                                    {card().members === 1 ? "member" : "members"}
                                  </span>
                                </span>
                                <span class="inline-flex items-center gap-1.5">
                                  <Icon name="gitBranch" class="size-3.5" />
                                  {card().environments}
                                  <span class="sr-only">
                                    {card().environments === 1 ? "environment" : "environments"}
                                  </span>
                                </span>
                              </span>
                              <span class="truncate">
                                Updated <RelativeTime time={card().updatedAt} />
                              </span>
                            </div>
                          </>
                        )}
                      </Show>
                    </li>
                  );
                }}
              </For>
              <Show when={canCreate()}>
                <li>
                  <button
                    type="button"
                    onClick={() => setCreating(true)}
                    class="flex size-full min-h-44 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-300 text-[0.8125rem] font-medium text-muted transition-colors hover:border-brand hover:bg-brand-soft hover:text-brand dark:border-zinc-700"
                  >
                    <span class="flex size-9 items-center justify-center rounded-full border border-current/30">
                      <Icon name="plus" />
                    </span>
                    Create a project
                  </button>
                </li>
              </Show>
            </ul>
          </Show>
        </Loading>
      </Page>
    </AppShell>
  );
}

function ProjectsSkeleton() {
  return (
    <div role="status" class="flex flex-col gap-6">
      <span class="sr-only">Loading projects…</span>
      <div class="flex flex-col gap-2">
        <Skeleton class="h-6 w-32 opacity-25" />
        <Skeleton class="h-3 w-56 opacity-15" />
      </div>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <For each={[0, 1, 2]}>
          {() => (
            <div class="flex flex-col gap-4 rounded-xl border border-line bg-surface p-5">
              <div class="flex items-center gap-3">
                <Skeleton class="size-10 rounded-xl opacity-20" />
                <div class="flex flex-1 flex-col gap-1.5">
                  <Skeleton class="h-3.5 w-24 opacity-25" />
                  <Skeleton class="h-2.5 w-16 opacity-15" />
                </div>
              </div>
              <Skeleton class="h-8 w-full opacity-10" />
            </div>
          )}
        </For>
      </div>
    </div>
  );
}

const newProjectSchema = z.object({
  name: z.string().trim().min(1, "A project needs a name"),
  slug: z
    .string()
    .regex(/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/, "Lowercase letters, digits and dashes"),
});

function NewProjectDrawer(props: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const createProject = useConvexMutation(api.projects.create);
  const [slugEdited, setSlugEdited] = createSignal(false);

  const form = createForm({
    defaultValues: { name: "", slug: "" },
    schema: newProjectSchema,
    onSubmit: async (values) => {
      try {
        await createProject(values);
        toast("Project created", { description: values.name });
        props.onOpenChange(false);
        form.reset();
        setSlugEdited(false);
      } catch (error) {
        const appError = toAppError(error);
        if (appError.code === "CONFLICT") form.setErrors({ slug: appError.message });
        else form.setErrors(fieldErrorsOf(appError));
        toast(appError.code === "FORBIDDEN" ? "Not allowed" : "Couldn't create the project", {
          description: appError.message,
        });
      }
    },
  });

  return (
    <FormDrawer
      trigger="New project"
      title="New project"
      description="A project holds its own schema, content, locales and members."
      open={props.open}
      onOpenChange={props.onOpenChange}
      onSubmit={() => void form.submit()}
      submitLabel="Create project"
      submitting={form.isSubmitting()}
    >
      <TextField
        label="Name"
        name="name"
        value={form.values().name}
        onValueChange={(value) => {
          form.setValue("name", value);
          if (!slugEdited()) form.setValue("slug", slugify(value));
        }}
        error={form.errors().name}
      />
      <TextField
        label="Slug"
        name="slug"
        description="Used in URLs and the API endpoint."
        value={form.values().slug}
        onValueChange={(value) => {
          setSlugEdited(true);
          form.setValue("slug", value);
        }}
        error={form.errors().slug}
      />
    </FormDrawer>
  );
}
