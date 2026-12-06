import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { PERMISSION_INFO } from "@tessera/core";
import {
  Badge,
  Button,
  FormDrawer,
  MultiSelectField,
  SelectField,
  TextField,
  tableClasses,
} from "@tessera/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { Spinner } from "~/components/Spinner";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";

/** Where the deployment serves HTTP actions; the GraphQL endpoint lives there. */
const SITE_URL = import.meta.env.VITE_CONVEX_SITE_URL as string | undefined;

const ACCESS_OPTIONS = [
  { value: "published", label: "Published content" },
  { value: "preview", label: "Published and draft content (preview)" },
];
const STAGES_BY_ACCESS: Record<string, string[]> = {
  published: ["PUBLISHED"],
  preview: ["DRAFT", "PUBLISHED"],
};
/** Write permissions a token may have, with the short label the token list shows. */
const WRITE_OPTIONS = (
  [
    ["content:create", "create"],
    ["content:update", "update"],
    ["content:delete", "delete"],
    ["content:publish", "publish"],
    ["schema:write", "schema"],
  ] as const
).map(([permission, short]) => ({
  value: permission,
  label:
    permission === "schema:write"
      ? `${PERMISSION_INFO[permission].label} (for the CLI)`
      : PERMISSION_INFO[permission].label,
  short,
}));
const EXPIRY_OPTIONS = [
  { value: "never", label: "Never" },
  { value: "30", label: "In 30 days" },
  { value: "90", label: "In 90 days" },
  { value: "365", label: "In a year" },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const formatTime = (time: number | undefined) =>
  time === undefined ? "—" : new Date(time).toLocaleString();

export function ApiTokensSection() {
  const workspace = useWorkspace();
  const tokens = useQuery(() =>
    convexQuery(api.apiTokens.list, { projectId: workspace().project._id }),
  );
  const revoke = useConvexMutation(api.apiTokens.revoke);
  const confirmRevoke = createConfirm<{ name: string }>();
  const [created, setCreated] = createSignal<string | null>(null);
  const endpoint = () => (SITE_URL ? `${SITE_URL}/graphql` : null);
  const restBase = () => (SITE_URL ? `${SITE_URL}/rest/v1` : null);

  const onRevoke = async (tokenId: Id<"apiTokens">, name: string) => {
    if (!(await confirmRevoke({ name }))) return;
    try {
      await revoke({ tokenId });
      toast("Token revoked", { description: name });
    } catch (error) {
      toast("Couldn't revoke the token", { description: toAppError(error).message });
    }
  };

  return (
    <section class="flex flex-col gap-4" aria-labelledby="tokens-heading">
      <div class="flex items-center justify-between gap-4">
        <div>
          <h2 id="tokens-heading" class="text-lg font-semibold">
            API tokens
          </h2>
          <p class="text-sm text-muted">
            Tokens read, and with write permissions change, this environment's content over the
            GraphQL API
            <Show when={endpoint()}>
              {(url) => (
                <>
                  {" at "}
                  <code class="rounded bg-slate-100 px-1 font-mono text-xs dark:bg-slate-800">
                    {url()}
                  </code>
                </>
              )}
            </Show>
            <Show when={restBase()}>
              {(url) => (
                <>
                  {" and the REST API at "}
                  <code class="rounded bg-slate-100 px-1 font-mono text-xs dark:bg-slate-800">
                    {url()}
                  </code>{" "}
                  (described by <code class="font-mono text-xs">openapi.json</code> there)
                </>
              )}
            </Show>
            . Send one as <code class="font-mono text-xs">Authorization: Bearer …</code>.
          </p>
        </div>
        <TokenDrawer onCreated={setCreated} />
      </div>
      <Loading fallback={<Spinner />}>
        <table class={tableClasses.table} aria-label="API tokens">
          <thead class={tableClasses.head}>
            <tr>
              <th class={tableClasses.headCell}>Name</th>
              <th class={tableClasses.headCell}>Token</th>
              <th class={tableClasses.headCell}>Reads</th>
              <th class={tableClasses.headCell}>Writes</th>
              <th class={tableClasses.headCell}>Last used</th>
              <th class={tableClasses.headCell}>Expires</th>
              <th class={tableClasses.headCell}>
                <span class="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <For
              each={tokens.data.filter(
                (token) => token.environmentId === workspace().environment._id,
              )}
              fallback={
                <tr>
                  <td colspan={7} class="px-3 py-6 text-center text-muted">
                    No tokens yet.
                  </td>
                </tr>
              }
            >
              {(token) => (
                <tr class={tableClasses.row}>
                  <td class={tableClasses.cell}>{token.name}</td>
                  <td class={`${tableClasses.cell} font-mono text-xs`}>{token.prefix}…</td>
                  <td class={tableClasses.cell}>
                    <div class="flex gap-1">
                      <For each={token.stages}>{(stage) => <Badge>{stage}</Badge>}</For>
                    </div>
                  </td>
                  <td class={tableClasses.cell}>
                    <div class="flex flex-wrap gap-1">
                      <For
                        each={WRITE_OPTIONS.filter((option) =>
                          token.permissions.includes(option.value),
                        )}
                        fallback={<span class="text-muted">—</span>}
                      >
                        {(option) => <Badge tone="warning">{option.short}</Badge>}
                      </For>
                    </div>
                  </td>
                  <td class={`${tableClasses.cell} text-muted`}>{formatTime(token.lastUsedAt)}</td>
                  <td class={`${tableClasses.cell} text-muted`}>{formatTime(token.expiresAt)}</td>
                  <td class={`${tableClasses.cell} text-right`}>
                    <Button
                      variant="outline"
                      aria-label={`Revoke token ${token.name}`}
                      onClick={() => void onRevoke(token._id, token.name)}
                    >
                      Revoke
                    </Button>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Loading>
      <Dialog open={created() !== null} onOpenChange={(open) => !open && setCreated(null)}>
        <DialogBackdrop />
        <DialogContent class="w-full max-w-lg">
          <div class="flex flex-col gap-4">
            <DialogTitle class="text-lg font-semibold">Copy your token</DialogTitle>
            <DialogDescription class="text-sm text-muted">
              This is the only time it is shown. Store it somewhere safe; if it's lost, revoke it
              and create another.
            </DialogDescription>
            <code class="block rounded-md border border-line p-3 font-mono text-xs break-all select-all">
              {created()}
            </code>
            <div class="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(created() ?? "");
                  toast("Token copied");
                }}
              >
                Copy
              </Button>
              <DialogClose data-variant="solid">Done</DialogClose>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <AlertDialog controller={confirmRevoke.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<{ name: string }>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                Revoke {state.payload?.name}?
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                Requests with this token fail from now on.
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  Revoke token
                </AlertDialogClose>
              </div>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

interface TokenFormValues extends Record<string, unknown> {
  name: string;
  access: string;
  writes: string[];
  expiry: string;
}

const EMPTY_TOKEN: TokenFormValues = { name: "", access: "published", writes: [], expiry: "never" };

function TokenDrawer(props: { onCreated: (token: string) => void }) {
  const workspace = useWorkspace();
  const create = useConvexMutation(api.apiTokens.create);
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  const form = createForm<TokenFormValues>({
    defaultValues: EMPTY_TOKEN,
    onSubmit: async (values) => {
      // Mutations return the draft they wrote, so a token that writes content must read drafts.
      if (
        values.writes.some((permission) => permission.startsWith("content:")) &&
        values.access === "published"
      ) {
        setError("A token that writes needs to read drafts: choose “Published and draft content”.");
        return;
      }
      try {
        const { token } = await create({
          environmentId: workspace().environment._id,
          name: values.name,
          permissions: ["content:read", ...values.writes],
          stages: STAGES_BY_ACCESS[values.access] ?? ["PUBLISHED"],
          ...(values.expiry === "never"
            ? {}
            : { expiresAt: Date.now() + Number(values.expiry) * DAY_MS }),
        });
        setOpen(false);
        props.onCreated(token);
      } catch (cause) {
        setError(toAppError(cause).message);
      }
    },
  });

  return (
    <FormDrawer
      trigger="Create token"
      title="Create API token"
      description={`For the ${workspace().environment.displayName} environment.`}
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(EMPTY_TOKEN);
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel="Create token"
      submitting={form.isSubmitting()}
    >
      <TextField
        label="Name"
        description="Where the token is used, like “Website” or “Mobile app”."
        value={form.values().name}
        onValueChange={(value) => form.setValue("name", value)}
      />
      <SelectField
        label="Can read"
        options={ACCESS_OPTIONS}
        value={form.values().access}
        onValueChange={(value) => form.setValue("access", value ?? "published")}
      />
      <MultiSelectField
        label="Can write"
        description="Content writes let the token run mutations; schema changes let the CLI apply tessera.config.ts. Leave empty for a read-only token."
        placeholder="Nothing (read-only)"
        options={WRITE_OPTIONS}
        value={form.values().writes}
        onValueChange={(value) => form.setValue("writes", value)}
      />
      <SelectField
        label="Expires"
        options={EXPIRY_OPTIONS}
        value={form.values().expiry}
        onValueChange={(value) => form.setValue("expiry", value ?? "never")}
      />
      <Show when={error()}>
        <p role="alert" class="text-xs text-red-600">
          {error()}
        </p>
      </Show>
    </FormDrawer>
  );
}
