import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Badge, Card, CheckboxControl, EmptyState, Icon, tableClasses } from "@tessera/ui";
import { SwitchThumb, Switch as Toggle } from "@ui-sdk/solid/switch";
import { toast } from "@ui-sdk/solid/toast";
import { For, Loading, Show } from "solid-js";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { CopyButton, DetailRow, Mono, RowsSkeleton, SettingsSection, ViewOnlyBadge } from "./parts";

/** Where the deployment serves HTTP actions; the Content API lives there. */
const SITE_URL = import.meta.env.VITE_CONVEX_SITE_URL as string | undefined;

/** Public (tokenless) Content API access of the environment: which models, in which stages. */
export function PublicApiSection() {
  const workspace = useWorkspace();
  const canWrite = () => workspace().permissions.includes("settings:write");
  const query = () =>
    `project=${workspace().project.slug}&environment=${workspace().environment.apiId}`;

  return (
    <SettingsSection
      id="public-api"
      title="Public API"
      description="Let anyone read chosen models over GraphQL and REST without a token, for example a public website's published pages. Public requests are read-only and rate-limited per IP address."
      actions={
        <Show when={!canWrite()}>
          <ViewOnlyBadge permission="settings:write" />
        </Show>
      }
    >
      <div
        role="note"
        class="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[0.8125rem] leading-5 text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200"
      >
        <Icon name="shield" class="mt-0.5 size-4 shrink-0" />
        <p class="m-0">
          Anyone who knows this project's slug can read every entry of a public model in the stages
          you choose, without signing in. Keep <strong class="font-semibold">Draft</strong> private
          unless unpublished work is meant to be seen, and use API tokens for everything else.
        </p>
      </div>
      <Card
        title="Models"
        description="Only models switched on here exist in the public schema."
        flush
      >
        <Loading fallback={<RowsSkeleton rows={4} />}>
          <ModelsTable canWrite={canWrite()} />
        </Loading>
      </Card>
      <Show when={SITE_URL}>
        {(site) => (
          <Card title="Endpoints without a token" flush>
            <dl class="m-0 divide-y divide-line">
              <DetailRow label="GraphQL">
                <Mono class="min-w-0 truncate">{`${site()}/graphql?${query()}`}</Mono>
                <CopyButton
                  value={`${site()}/graphql?${query()}`}
                  label="Copy the public GraphQL endpoint"
                  copied="Endpoint copied"
                />
              </DetailRow>
              <DetailRow label="REST">
                <Mono class="min-w-0 truncate">{`${site()}/rest/v1/<collection>?${query()}`}</Mono>
                <CopyButton
                  value={`${site()}/rest/v1/openapi.json?${query()}`}
                  label="Copy the public OpenAPI document URL"
                  copied="URL copied"
                />
              </DetailRow>
            </dl>
          </Card>
        )}
      </Show>
    </SettingsSection>
  );
}

function ModelsTable(props: { canWrite: boolean }) {
  const workspace = useWorkspace();
  const access = useQuery(() =>
    convexQuery(api.publicAccess.get, { environmentId: workspace().environment._id }),
  );
  const update = useConvexMutation(api.publicAccess.update);
  const models = () => workspace().snapshot.models.filter((model) => model.kind !== "component");
  const stagesOf = (modelId: string) =>
    access.data.models.find((entry) => entry.modelId === modelId)?.stages ?? [];
  const defaultStage = () =>
    workspace().environment.stages.find((stage) => stage.apiId === "PUBLISHED")?.apiId ??
    workspace().environment.stages[0]?.apiId;

  /** Saves `modelId` as public in `stages`, or private when there are none. */
  const save = async (modelId: string, stages: string[], message: string) => {
    const others = access.data.models.filter((entry) => entry.modelId !== modelId);
    try {
      await update({
        environmentId: workspace().environment._id,
        models: stages.length > 0 ? [...others, { modelId, stages }] : others,
      });
      toast(message);
    } catch (error) {
      toast("Couldn't change public access", { description: toAppError(error).message });
    }
  };

  return (
    <Show
      when={models().length > 0}
      fallback={
        <EmptyState
          icon="layers"
          title="No models yet"
          description="Add a model on the Schema page, then choose here whether anyone may read it."
        />
      }
    >
      <div class={tableClasses.scroller}>
        <table class={tableClasses.table} aria-label="Public models">
          <thead class={tableClasses.head}>
            <tr>
              <th class={tableClasses.headCell}>Model</th>
              <th class={`${tableClasses.headCell} w-px`}>Public</th>
              <th class={tableClasses.headCell}>Readable stages</th>
            </tr>
          </thead>
          <tbody>
            <For each={models()}>
              {(model) => (
                <tr class={tableClasses.row}>
                  <td class={tableClasses.cell}>
                    <div class="flex min-w-0 flex-col gap-0.5">
                      <span class="font-medium">{model.displayName}</span>
                      <span class="font-mono text-xs text-muted">{model.apiId}</span>
                    </div>
                  </td>
                  <td class={`${tableClasses.cell} whitespace-nowrap`}>
                    <div class="flex items-center gap-2.5">
                      <Toggle
                        aria-label={`Public access to ${model.displayName}`}
                        checked={stagesOf(model.id).length > 0}
                        disabled={!props.canWrite}
                        onCheckedChange={(checked) => {
                          const stage = defaultStage();
                          void save(
                            model.id,
                            checked && stage ? [stage] : [],
                            checked
                              ? `${model.displayName} is public`
                              : `${model.displayName} is private`,
                          );
                        }}
                      >
                        <SwitchThumb />
                      </Toggle>
                      {/* The switch alone says it on narrow tables; the stages column needs the room. */}
                      <span class="hidden @md/table:inline-flex">
                        <Show
                          when={stagesOf(model.id).length > 0}
                          fallback={<span class="text-[0.8125rem] text-muted">Private</span>}
                        >
                          <Badge tone="warning">Public</Badge>
                        </Show>
                      </span>
                    </div>
                  </td>
                  <td class={tableClasses.cell}>
                    <Show
                      when={stagesOf(model.id).length > 0}
                      fallback={<span class="text-[0.8125rem] text-muted">Needs a token</span>}
                    >
                      <fieldset class="m-0 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-0 p-0">
                        <legend class="sr-only">
                          Stages of {model.displayName} anyone may read
                        </legend>
                        <For each={workspace().environment.stages}>
                          {(stage) => (
                            <span class="inline-flex items-center gap-2 text-[0.8125rem]">
                              <CheckboxControl
                                label={`${model.displayName} readable in ${stage.displayName}`}
                                checked={stagesOf(model.id).includes(stage.apiId)}
                                disabled={!props.canWrite}
                                onCheckedChange={(checked) => {
                                  const current = stagesOf(model.id).filter(
                                    (apiId) => apiId !== stage.apiId,
                                  );
                                  void save(
                                    model.id,
                                    checked ? [...current, stage.apiId] : current,
                                    `${model.displayName}: ${stage.displayName} ${checked ? "is public" : "is private"}`,
                                  );
                                }}
                              />
                              <span aria-hidden="true">{stage.displayName}</span>
                            </span>
                          )}
                        </For>
                      </fieldset>
                    </Show>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
    </Show>
  );
}
