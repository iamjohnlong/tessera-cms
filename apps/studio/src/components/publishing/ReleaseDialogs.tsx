import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import {
  Button,
  DateTimeField,
  SelectField,
  Skeleton,
  SwitchField,
  TextAreaField,
  TextField,
} from "@tessera/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, Loading, Show } from "solid-js";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import {
  EDITABLE_RELEASE,
  formatWhen,
  localTimeZone,
  type ReleaseSummary,
  zoneLabel,
} from "./shared";

/** A small dialog: title, description, fields, and Cancel plus one submit button. */
function FormDialog(props: {
  title: string;
  description: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: () => JSX.Element;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-md gap-0 p-0">
        <header class="flex flex-col gap-1 px-5 pt-5 pb-4">
          <DialogTitle class="text-base font-semibold">{props.title}</DialogTitle>
          <DialogDescription class="text-[0.8125rem] text-muted">
            {props.description}
          </DialogDescription>
        </header>
        <Show when={props.open}>{props.children()}</Show>
      </DialogContent>
    </Dialog>
  );
}

/** The body and footer of a FormDialog's form, with its error. */
function FormBody(props: {
  submitLabel: string;
  disabled: boolean;
  error: string | undefined;
  onSubmit: () => void;
  children: JSX.Element;
}) {
  return (
    <form
      class="flex flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit();
      }}
    >
      <div class="flex flex-col gap-4 border-y border-line px-5 py-4">
        {props.children}
        <Show when={props.error}>
          <p role="alert" class="text-[0.8125rem] text-red-600 dark:text-red-400">
            {props.error}
          </p>
        </Show>
      </div>
      <footer class="flex items-center justify-end gap-2 px-5 py-3.5">
        <DialogClose>Cancel</DialogClose>
        <Button type="submit" variant="solid" disabled={props.disabled}>
          {props.submitLabel}
        </Button>
      </footer>
    </form>
  );
}

/** Runs a mutation for a dialog: busy while it runs, its error kept for the form. */
function createSubmit() {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | undefined>();
  const submit = async (run: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await run();
      return true;
    } catch (caught) {
      setError(toAppError(caught).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, submit };
}

/**
 * Creates a release (`release` absent) or edits one: its name, description and whether it may
 * run in batches when it's too big for one transaction.
 */
export function ReleaseDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  release?: {
    _id: Id<"releases">;
    name: string;
    description?: string | undefined;
    allowBatched: boolean;
  };
  onCreated?: (releaseId: Id<"releases">) => void;
}) {
  return (
    <FormDialog
      title={props.release ? "Edit release" : "New release"}
      description="A release publishes and unpublishes a group of entries together, now or at a set time."
      open={props.open}
      onOpenChange={props.onOpenChange}
    >
      {() => <ReleaseForm {...props} />}
    </FormDialog>
  );
}

function ReleaseForm(props: Parameters<typeof ReleaseDialog>[0]) {
  const workspace = useWorkspace();
  const create = useConvexMutation(api.releases.create);
  const update = useConvexMutation(api.releases.update);
  const [name, setName] = createSignal(props.release?.name ?? "");
  const [description, setDescription] = createSignal(props.release?.description ?? "");
  const [allowBatched, setAllowBatched] = createSignal(props.release?.allowBatched ?? false);
  const { busy, error, submit } = createSubmit();
  const save = async () => {
    const current = props.release;
    const saved = await submit(async () => {
      if (current) {
        await update({
          releaseId: current._id,
          name: name(),
          description: description(),
          allowBatched: allowBatched(),
        });
      } else {
        const releaseId = await create({
          environmentId: workspace().environment._id,
          name: name(),
          description: description(),
          allowBatched: allowBatched(),
        });
        props.onCreated?.(releaseId);
      }
    });
    if (saved) {
      toast(current ? "Release saved" : "Release created");
      props.onOpenChange(false);
    }
  };
  return (
    <FormBody
      submitLabel={props.release ? "Save" : "Create release"}
      disabled={busy() || !name().trim()}
      error={error()}
      onSubmit={() => void save()}
    >
      <TextField
        label="Name"
        placeholder="e.g. Spring launch"
        value={name()}
        onValueChange={setName}
        required
      />
      <TextAreaField
        label="Description"
        rows={2}
        value={description()}
        onValueChange={setDescription}
      />
      <SwitchField
        label="Allow a non-atomic run"
        description="Releases that fit one transaction (about 500 entries) always run all-or-nothing. Bigger ones run in batches only with this on; failed items are reported."
        checked={allowBatched()}
        onCheckedChange={setAllowBatched}
      />
    </FormBody>
  );
}

/** Runs the release at a time entered in the person's time zone. */
export function ScheduleReleaseDialog(props: {
  releaseId: Id<"releases">;
  runAt?: number | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <FormDialog
      title="Schedule release"
      description="It runs as you at that time, and only if you may still publish then."
      open={props.open}
      onOpenChange={props.onOpenChange}
    >
      {() => <ScheduleReleaseForm {...props} />}
    </FormDialog>
  );
}

function ScheduleReleaseForm(props: Parameters<typeof ScheduleReleaseDialog>[0]) {
  const schedule = useConvexMutation(api.releases.schedule);
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  const [when, setWhen] = createSignal<string | null>(
    new Date(props.runAt ?? tomorrow.getTime()).toISOString(),
  );
  const { busy, error, submit } = createSubmit();
  const save = async () => {
    const value = when();
    const runAt = value ? Date.parse(value) : Number.NaN;
    const saved = await submit(async () => {
      if (Number.isNaN(runAt)) throw new Error("Choose a date and time");
      await schedule({ releaseId: props.releaseId, runAt, timezone: localTimeZone });
    });
    if (saved) {
      toast("Release scheduled", { description: formatWhen(runAt) });
      props.onOpenChange(false);
    }
  };
  return (
    <FormBody submitLabel="Schedule" disabled={busy()} error={error()} onSubmit={() => void save()}>
      <DateTimeField
        label="Date and time"
        description={`In your time zone, ${zoneLabel()}. Saved in UTC.`}
        value={when()}
        onValueChange={setWhen}
        required
      />
    </FormBody>
  );
}

/** Moves every item of one release into another (where both have an entry, the target's wins). */
export function MergeReleaseDialog(props: {
  release: { _id: Id<"releases">; name: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onMerged?: (targetId: Id<"releases">) => void;
}) {
  return (
    <FormDialog
      title={`Merge ${props.release.name}`}
      description="Its entries move into the release you choose, and this release is deleted. Entries in both keep the chosen release's action."
      open={props.open}
      onOpenChange={props.onOpenChange}
    >
      {() => (
        <Loading fallback={<Skeleton class="mx-5 mb-5 h-20" />}>
          <MergeForm {...props} />
        </Loading>
      )}
    </FormDialog>
  );
}

/** Loads the releases to merge into, then shows the form. */
function MergeForm(props: Parameters<typeof MergeReleaseDialog>[0]) {
  const workspace = useWorkspace();
  const releases = useQuery(() =>
    convexQuery(api.releases.list, { environmentId: workspace().environment._id }),
  );
  return (
    <Show when={releases.data}>{(data) => <MergeFormBody {...props} releases={data()} />}</Show>
  );
}

function MergeFormBody(
  props: Parameters<typeof MergeReleaseDialog>[0] & { releases: ReleaseSummary[] },
) {
  const merge = useConvexMutation(api.releases.merge);
  const targets = () =>
    props.releases.filter(
      (release) => release._id !== props.release._id && EDITABLE_RELEASE[release.status],
    );
  const [targetId, setTargetId] = createSignal<string | null>(targets()[0]?._id ?? null);
  const { busy, error, submit } = createSubmit();
  const save = async () => {
    const target = targets().find((release) => release._id === targetId());
    if (!target) return;
    let moved = 0;
    const saved = await submit(async () => {
      moved = (await merge({ sourceId: props.release._id, targetId: target._id })).moved;
    });
    if (saved) {
      toast(`Merged into ${target.name}`, {
        description: `${moved} ${moved === 1 ? "entry" : "entries"} moved`,
      });
      props.onOpenChange(false);
      props.onMerged?.(target._id);
    }
  };
  return (
    <FormBody
      submitLabel="Merge"
      disabled={busy() || !targetId()}
      error={error() ?? (targets().length === 0 ? "There's no other open release." : undefined)}
      onSubmit={() => void save()}
    >
      <SelectField
        label="Into release"
        options={targets().map((release) => ({ value: release._id, label: release.name }))}
        value={targetId()}
        onValueChange={setTargetId}
      />
    </FormBody>
  );
}
