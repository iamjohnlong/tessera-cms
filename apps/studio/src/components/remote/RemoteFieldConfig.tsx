import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery, useConvexAction } from "@tessera/convex-solid";
import type { ModelDef, RemoteRequest } from "@tessera/core";
import { Badge, Button, Icon, SelectField, Skeleton } from "@tessera/ui";
import type { FunctionReturnType } from "convex/server";
import { createSignal, Loading, Show } from "solid-js";
import { EntryPicker } from "~/components/entries/EntryPicker";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { OutcomeData, PlaceholderList, RequestEditor, starterRequest } from "./remoteUi";

/** What the field drawer keeps of a remote or external reference field's config. */
export interface RemoteConfigValues {
  remoteSourceId: string | null;
  remoteType: string | null;
  remoteRequest: RemoteRequest | null;
}

type Preview = FunctionReturnType<typeof api.remoteSources.previewField>;

/**
 * The field drawer's configuration of a remote field (source, return type, request, preview
 * with an entry) or an external reference (source and the type editors pick records of).
 */
export function RemoteFieldConfig(
  props: RemoteConfigValues & {
    type: "remote" | "externalReference";
    model: ModelDef;
    list: boolean;
    onChange: (patch: Partial<RemoteConfigValues>) => void;
  },
) {
  const workspace = useWorkspace();
  const sources = useQuery(() =>
    convexQuery(api.remoteSources.list, { environmentId: workspace().environment._id }),
  );
  const source = () =>
    sources.data.find((candidate) => candidate.sourceId === props.remoteSourceId);

  return (
    <Loading fallback={<Skeleton class="h-16" />}>
      <Show
        when={sources.data.length > 0}
        fallback={
          <p class="m-0 rounded-lg border border-dashed border-line px-3.5 py-3 text-[0.8125rem] text-muted">
            This environment has no remote sources yet.{" "}
            <Link
              to="/projects/$slug/settings"
              params={{ slug: workspace().project.slug }}
              search={{ section: "remote-sources" }}
              class="link"
            >
              Add one in Settings
            </Link>
            , then come back.
          </p>
        }
      >
        <SelectField
          label="Remote source"
          placeholder="Choose a source"
          options={sources.data.map((candidate) => ({
            value: candidate.sourceId,
            label: `${candidate.name} (${candidate.kind === "graphql" ? "GraphQL" : "REST"})`,
          }))}
          value={props.remoteSourceId}
          onValueChange={(sourceId) => {
            const next = sources.data.find((candidate) => candidate.sourceId === sourceId);
            const types =
              props.type === "remote" ? (next?.types ?? []) : (next?.externalTypes ?? []);
            props.onChange({
              remoteSourceId: sourceId,
              remoteType:
                props.remoteType && types.includes(props.remoteType)
                  ? props.remoteType
                  : (types[0] ?? null),
              ...(props.type === "remote" && next && next.kind !== source()?.kind
                ? {
                    remoteRequest: starterRequest(
                      next.kind,
                      "/items/{{doc.id}}",
                      "query ($id: ID!) {\n  item(id: $id) {\n    id\n  }\n}",
                    ),
                  }
                : {}),
            });
          }}
        />
        <Show when={source()}>
          {(current) => (
            <Show
              when={props.type === "remote"}
              fallback={
                <ExternalTypeChoice
                  source={current()}
                  value={props.remoteType}
                  onChange={(remoteType) => props.onChange({ remoteType })}
                />
              }
            >
              <SelectField
                label="Returns"
                description={`One ${current().typePrefix}${props.remoteType ?? "record"}, or a list when List is on below.`}
                options={current().types.map((type) => ({
                  value: type,
                  label: `${current().typePrefix}${type}`,
                }))}
                value={props.remoteType}
                onValueChange={(remoteType) => props.onChange({ remoteType })}
              />
              <RequestEditor
                kind={current().kind}
                value={props.remoteRequest ?? starterRequest(current().kind, "", "")}
                onChange={(remoteRequest) => props.onChange({ remoteRequest })}
                hint={
                  <>
                    Fill templates from the entry:{" "}
                    <PlaceholderList
                      placeholders={[
                        "{{doc.id}}",
                        ...props.model.fields
                          .filter((field) => field.type !== "remote")
                          .map((field) => `{{doc.${field.apiId}}}`),
                        "{{locale}}",
                      ]}
                    />
                  </>
                }
              />
              <Show when={props.model.kind !== "component"}>
                <FieldPreview
                  model={props.model}
                  sourceId={current().sourceId}
                  request={props.remoteRequest}
                  list={props.list}
                />
              </Show>
            </Show>
          )}
        </Show>
      </Show>
    </Loading>
  );
}

/** An external reference's record type: one the source can search (its external types). */
function ExternalTypeChoice(props: {
  source: FunctionReturnType<typeof api.remoteSources.list>[number];
  value: string | null;
  onChange: (type: string | null) => void;
}) {
  const workspace = useWorkspace();
  return (
    <Show
      when={props.source.externalTypes.length > 0}
      fallback={
        <p class="m-0 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-[0.8125rem] text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          {props.source.name} has no searchable types yet. Add an external type (its search and
          lookup requests) under{" "}
          <Link
            to="/projects/$slug/settings"
            params={{ slug: workspace().project.slug }}
            search={{ section: "remote-sources" }}
            class="link"
          >
            Settings → Remote sources
          </Link>
          .
        </p>
      }
    >
      <SelectField
        label="Record type"
        description="Editors search records of this type with the source's search request; the API fetches the picked record by id."
        options={props.source.externalTypes.map((type) => ({
          value: type,
          label: `${props.source.typePrefix}${type}`,
        }))}
        value={props.value}
        onValueChange={props.onChange}
      />
    </Show>
  );
}

/** "Preview with an entry": the unsaved request, rendered for a picked entry's saved draft. */
function FieldPreview(props: {
  model: ModelDef;
  sourceId: string;
  request: RemoteRequest | null;
  list: boolean;
}) {
  const workspace = useWorkspace();
  const preview = useConvexAction(api.remoteSources.previewField);
  const [picking, setPicking] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [result, setResult] = createSignal<Preview | null>(null);

  const run = async (entryId: string) => {
    const request = props.request;
    if (!request) return;
    setBusy(true);
    try {
      setResult(
        await preview({
          entryId,
          fieldApiId: "",
          locale: workspace().environment.defaultLocale,
          fresh: true,
          draft: { sourceId: props.sourceId, request, list: props.list },
        }),
      );
    } catch (error) {
      setResult({
        sourceName: "",
        outcome: { ok: false, code: toAppError(error).code, message: toAppError(error).message },
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="flex flex-col gap-3 rounded-lg border border-line bg-canvas/50 p-3.5">
      <div class="flex items-center gap-3">
        <span class="min-w-0 flex-1 text-xs text-muted">
          Try the request with one of this model's entries (its saved draft, in{" "}
          {workspace().environment.defaultLocale}).
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={busy() || !props.request}
          onClick={() => setPicking(true)}
        >
          <Icon name="eye" class="size-3.5" />
          {busy() ? "Fetching…" : "Preview with an entry"}
        </Button>
      </div>
      <Show when={result()}>
        {(current) => (
          <Show
            when={current().outcome.ok}
            fallback={
              <p role="alert" class="m-0 text-xs text-red-600 dark:text-red-400">
                <Badge tone="danger">{current().outcome.code ?? "Error"}</Badge>{" "}
                {current().outcome.message}
              </p>
            }
          >
            <div class="max-h-72 overflow-auto rounded-md border border-line bg-surface p-3">
              <OutcomeData text={current().outcome.data} />
            </div>
          </Show>
        )}
      </Show>
      <EntryPicker
        open={picking()}
        onOpenChange={setPicking}
        title={`Preview with a ${props.model.displayName} entry`}
        modelIds={[props.model.id]}
        locale={workspace().environment.defaultLocale}
        multiple={false}
        excludeIds={[]}
        onPick={(ids) => {
          const [entryId] = ids;
          if (entryId) void run(entryId);
        }}
      />
    </div>
  );
}
