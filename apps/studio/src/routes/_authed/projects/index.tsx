import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { slugify } from "@tessera/core";
import { FormDrawer, TextField } from "@tessera/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { z } from "zod";
import { Spinner } from "~/components/Spinner";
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

function ProjectsPage() {
  const projects = useQuery(() => convexQuery(api.projects.list, {}));
  const me = useQuery(() => convexQuery(api.instance.me, {}));
  return (
    <AppShell
      header={<BrandHeader />}
      navigation={<ProjectsGroup />}
      breadcrumbs={<Breadcrumbs crumbs={[{ label: "Projects" }]} />}
    >
      <div class="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6">
        <Loading fallback={<Spinner />}>
          <div class="flex items-center justify-between">
            <h1 class="text-xl font-semibold">Projects</h1>
            <Show when={me.data.role === "owner" || me.data.role === "admin"}>
              <NewProjectDrawer />
            </Show>
          </div>
          <ul
            class="flex flex-col divide-y divide-line rounded-xl border border-line"
            aria-label="Projects"
          >
            <For
              each={projects.data}
              fallback={
                <li class="p-4 text-sm text-muted">No projects yet. Create the first one.</li>
              }
            >
              {(project) => (
                <li class="flex items-center justify-between p-4">
                  <Link
                    to="/projects/$slug"
                    params={{ slug: project.slug }}
                    search={{ env: "main" }}
                    class="font-medium hover:underline"
                  >
                    {project.name}
                  </Link>
                  <span class="font-mono text-xs text-muted">{project.slug}</span>
                </li>
              )}
            </For>
          </ul>
        </Loading>
      </div>
    </AppShell>
  );
}

const newProjectSchema = z.object({
  name: z.string().trim().min(1, "A project needs a name"),
  slug: z
    .string()
    .regex(/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/, "Lowercase letters, digits and dashes"),
});

function NewProjectDrawer() {
  const createProject = useConvexMutation(api.projects.create);
  const [open, setOpen] = createSignal(false);
  const [slugEdited, setSlugEdited] = createSignal(false);

  const form = createForm({
    defaultValues: { name: "", slug: "" },
    schema: newProjectSchema,
    onSubmit: async (values) => {
      try {
        await createProject(values);
        toast("Project created", { description: values.name });
        setOpen(false);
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
      open={open()}
      onOpenChange={setOpen}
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
