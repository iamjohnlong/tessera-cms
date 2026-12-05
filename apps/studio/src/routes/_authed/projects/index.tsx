import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { slugify } from "@tessera/core";
import { Button, TextField } from "@tessera/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { z } from "zod";
import { Spinner } from "~/components/Spinner";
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
    <main class="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6">
      <Loading fallback={<Spinner />}>
        <div class="flex items-center justify-between">
          <h1 class="text-xl font-semibold">Projects</h1>
          <Show when={me.data.role === "owner" || me.data.role === "admin"}>
            <NewProjectDialog />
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
    </main>
  );
}

const newProjectSchema = z.object({
  name: z.string().trim().min(1, "A project needs a name"),
  slug: z
    .string()
    .regex(/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/, "Lowercase letters, digits and dashes"),
});

function NewProjectDialog() {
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
    <Dialog open={open()} onOpenChange={(next) => setOpen(next)}>
      <DialogTrigger data-variant="solid">New project</DialogTrigger>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-md">
        <form
          class="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void form.submit();
          }}
        >
          <div class="flex flex-col gap-1">
            <DialogTitle class="text-lg font-semibold">New project</DialogTitle>
            <DialogDescription class="text-sm text-muted">
              A project holds its own schema, content, locales and members.
            </DialogDescription>
          </div>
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
          <div class="flex justify-end gap-2">
            <DialogClose>Cancel</DialogClose>
            <Button type="submit" variant="solid" disabled={form.isSubmitting()}>
              Create project
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
