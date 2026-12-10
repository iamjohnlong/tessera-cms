import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Badge, Button, Card, Icon, RelativeTime, TextField } from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Show } from "solid-js";
import {
  TranslationExportDialog,
  TranslationImportDialog,
} from "~/components/translations/TranslationFiles";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import {
  type Confirmation,
  ConfirmDialog,
  CopyButton,
  DetailRow,
  FormError,
  Mono,
  REVEAL_ON_HOVER,
  RowMenu,
  RowsSkeleton,
  SettingsSection,
} from "./parts";

/**
 * Settings → Translations (L10N-08, docs/TRANSLATION-FILES.md): exporting and importing
 * translation files for vendors, the project's translation memory, and the connectors
 * translate-from-locale can use (DeepL, Google Translate, webhook connectors).
 */
export function TranslationsSection() {
  const workspace = useWorkspace();
  const [exporting, setExporting] = createSignal(false);
  const [importing, setImporting] = createSignal(false);
  return (
    <SettingsSection
      id="translations"
      title="Translations"
      description="Send texts to translation vendors as XLIFF or CSV and import their work, reuse approved translations, and connect machine translation."
      actions={
        <>
          <Show when={workspace().permissions.includes("content:update")}>
            <Button onClick={() => setImporting(true)}>
              <Icon name="upload" class="size-3.5" />
              Import translations
            </Button>
          </Show>
          <Button variant="solid" onClick={() => setExporting(true)}>
            <Icon name="arrowDown" class="size-3.5" />
            Export for translation
          </Button>
        </>
      }
    >
      <MemoryCard />
      <ConnectorsCard />
      <TranslationExportDialog open={exporting()} onOpenChange={setExporting} />
      <TranslationImportDialog open={importing()} onOpenChange={setImporting} />
    </SettingsSection>
  );
}

function MemoryCard() {
  const workspace = useWorkspace();
  const environmentId = () => workspace().environment._id;
  const stats = useQuery(() =>
    convexQuery(api.translations.memoryStats, { environmentId: environmentId() }),
  );
  const recent = useQuery(() =>
    convexQuery(api.translations.memory, {
      environmentId: environmentId(),
      paginationOpts: { numItems: 20, cursor: null },
    }),
  );
  const clear = useConvexMutation(api.translations.clearMemory);
  const removeRow = useConvexMutation(api.translations.deleteMemoryRow);
  const confirm = createConfirm<Confirmation>();
  const canWrite = () => workspace().permissions.includes("settings:write");
  const languageOf = (code: string) =>
    workspace().environment.locales.find((locale) => locale.code === code)?.displayName ?? code;

  const onClear = async (pair?: { sourceLocale: string; targetLocale: string }) => {
    const confirmed = await confirm({
      title: pair
        ? `Clear ${languageOf(pair.sourceLocale)} → ${languageOf(pair.targetLocale)}?`
        : "Clear the translation memory?",
      description:
        "Remembered translations are deleted; exports and translate-from-locale no longer pre-fill them. Content isn't changed.",
      action: "Clear memory",
    });
    if (!confirmed) return;
    try {
      let deleted = 0;
      for (;;) {
        const result = await clear({ environmentId: environmentId(), ...(pair ?? {}) });
        deleted += result.deleted;
        if (result.done) break;
      }
      toast(`Cleared ${deleted} remembered ${deleted === 1 ? "translation" : "translations"}`);
    } catch (error) {
      toast("Couldn't clear the memory", { description: toAppError(error).message });
    }
  };

  return (
    <Card
      title="Translation memory"
      description="Approved segment pairs from imported files and accepted translations. Exact matches pre-fill exports and translate-from-locale."
      flush
      actions={
        <Show when={canWrite() && (stats.data?.pairs.length ?? 0) > 0}>
          <Button size="sm" variant="ghost" onClick={() => void onClear()}>
            Clear all
          </Button>
        </Show>
      }
    >
      <Show when={stats.data} fallback={<RowsSkeleton rows={2} />}>
        {(data) => (
          <Show
            when={data().pairs.length > 0}
            fallback={
              <p class="m-0 px-5 py-4 text-[0.8125rem] text-muted">
                Nothing remembered yet. Importing a translated file, or accepting suggestions in
                translate-from-locale, adds to it.
              </p>
            }
          >
            <dl class="m-0 divide-y divide-line">
              <For each={data().pairs}>
                {(pair) => (
                  <div class="group/row">
                    <DetailRow
                      label={`${languageOf(pair.sourceLocale)} → ${languageOf(pair.targetLocale)}`}
                    >
                      <span class="tabular-nums">
                        {pair.count}
                        {data().truncated ? "+" : ""} {pair.count === 1 ? "segment" : "segments"}
                      </span>
                      <Show when={canWrite()}>
                        <span class={`ml-auto ${REVEAL_ON_HOVER}`}>
                          <RowMenu
                            label={`Actions for ${pair.sourceLocale} → ${pair.targetLocale}`}
                          >
                            <MenuItem
                              class="text-red-600 dark:text-red-400"
                              data-agent-confirm="Deletes the remembered translations of this pair of locales"
                              onSelect={() => void onClear(pair)}
                            >
                              <MenuItemIcon>
                                <Icon name="trash" />
                              </MenuItemIcon>
                              Clear
                            </MenuItem>
                          </RowMenu>
                        </span>
                      </Show>
                    </DetailRow>
                  </div>
                )}
              </For>
            </dl>
            <Show when={(recent.data?.page.length ?? 0) > 0}>
              <div class="border-t border-line px-5 pt-3 pb-1 text-xs font-medium text-muted">
                Recently remembered
              </div>
              <ul
                class="m-0 flex list-none flex-col divide-y divide-line p-0"
                aria-label="Recently remembered"
              >
                <For each={recent.data?.page ?? []}>
                  {(row) => (
                    <li class="group/row grid grid-cols-1 items-start gap-x-4 gap-y-1 px-5 py-2.5 text-[0.8125rem] sm:grid-cols-[1fr_1fr_auto]">
                      <span class="min-w-0 break-words" title={row.sourceLocale}>
                        <SegmentText text={row.source} />
                      </span>
                      <span class="min-w-0 break-words text-ink" title={row.targetLocale}>
                        <SegmentText text={row.target} />
                      </span>
                      <span class="flex items-center gap-2 text-xs text-muted">
                        <Badge>{row.origin === "import" ? "Imported" : "Accepted"}</Badge>
                        <RelativeTime time={row.updatedAt} />
                        <Show when={canWrite()}>
                          <span class={REVEAL_ON_HOVER}>
                            <RowMenu label="Remembered translation actions">
                              <MenuItem
                                class="text-red-600 dark:text-red-400"
                                onSelect={() =>
                                  void removeRow({ rowId: row._id }).catch((error: unknown) =>
                                    toast("Couldn't delete it", {
                                      description: toAppError(error).message,
                                    }),
                                  )
                                }
                              >
                                <MenuItemIcon>
                                  <Icon name="trash" />
                                </MenuItemIcon>
                                Forget
                              </MenuItem>
                            </RowMenu>
                          </span>
                        </Show>
                      </span>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Show>
        )}
      </Show>
      <ConfirmDialog controller={confirm.controller} />
    </Card>
  );
}

/** A remembered segment, its inline codes (`{1}`…`{/1}`, `{2/}`) muted so the text reads. */
function SegmentText(props: { text: string }) {
  return (
    <For each={props.text.split(/(\{\/?[A-Za-z0-9_-]+\/?\})/)}>
      {(part) => (
        <Show when={/^\{\/?[A-Za-z0-9_-]+\/?\}$/.test(part)} fallback={part}>
          <span class="font-mono text-[11px] text-muted/70">{part}</span>
        </Show>
      )}
    </For>
  );
}

function ConnectorsCard() {
  const workspace = useWorkspace();
  const providers = useQuery(() =>
    convexQuery(api.translations.providers, { environmentId: workspace().environment._id }),
  );
  const create = useConvexMutation(api.translations.createConnector);
  const remove = useConvexMutation(api.translations.deleteConnector);
  const confirm = createConfirm<Confirmation>();
  const canWrite = () => workspace().permissions.includes("settings:write");
  const [name, setName] = createSignal("");
  const [url, setUrl] = createSignal("");
  const [problem, setProblem] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);

  const add = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await create({ environmentId: workspace().environment._id, name: name(), url: url() });
      toast("Connector added", { description: name() });
      setName("");
      setUrl("");
    } catch (error) {
      setProblem(toAppError(error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="Connectors"
      description="Machine translation and translation memory services that translate-from-locale can use instead of the AI model."
      flush
    >
      <Show when={providers.data} fallback={<RowsSkeleton rows={2} />}>
        {(data) => (
          <>
            <dl class="m-0 divide-y divide-line">
              <DetailRow label="DeepL">
                <Show
                  when={data().deepl}
                  fallback={
                    <span class="text-[0.8125rem] text-muted">
                      Set <Mono>DEEPL_API_KEY</Mono> on the deployment
                    </span>
                  }
                >
                  <Badge tone="success">Configured</Badge>
                </Show>
              </DetailRow>
              <DetailRow label="Google Translate">
                <Show
                  when={data().google}
                  fallback={
                    <span class="text-[0.8125rem] text-muted">
                      Set <Mono>GOOGLE_TRANSLATE_API_KEY</Mono> on the deployment
                    </span>
                  }
                >
                  <Badge tone="success">Configured</Badge>
                </Show>
              </DetailRow>
              <For each={data().connectors}>
                {(connector) => (
                  <div class="group/row">
                    <DetailRow label={connector.name}>
                      <Mono class="min-w-0 truncate" title={connector.url}>
                        {connector.url}
                      </Mono>
                      <Show when={connector.secret}>
                        {(secret) => (
                          <CopyButton
                            value={secret()}
                            label={`Copy ${connector.name}'s signing secret`}
                            copied="Signing secret copied"
                          />
                        )}
                      </Show>
                      <Show when={canWrite()}>
                        <span class={`ml-auto ${REVEAL_ON_HOVER}`}>
                          <RowMenu label={`Actions for ${connector.name}`}>
                            <MenuItem
                              class="text-red-600 dark:text-red-400"
                              data-agent-confirm="Deletes this translation connector"
                              onSelect={async () => {
                                const confirmed = await confirm({
                                  title: `Delete ${connector.name}?`,
                                  description:
                                    "Translate-from-locale no longer offers it. Translations it made stay.",
                                  action: "Delete connector",
                                });
                                if (!confirmed) return;
                                await remove({ connectorId: connector._id }).catch(
                                  (error: unknown) =>
                                    toast("Couldn't delete it", {
                                      description: toAppError(error).message,
                                    }),
                                );
                              }}
                            >
                              <MenuItemIcon>
                                <Icon name="trash" />
                              </MenuItemIcon>
                              Delete
                            </MenuItem>
                          </RowMenu>
                        </span>
                      </Show>
                    </DetailRow>
                  </div>
                )}
              </For>
            </dl>
            <Show when={canWrite()}>
              <form
                class="flex flex-col gap-3 border-t border-line px-5 py-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  void add();
                }}
              >
                <span class="text-[0.8125rem] font-medium">Add a webhook connector</span>
                <p class="m-0 text-xs text-muted">
                  Tessera POSTs the segments to translate, signed with the connector's secret, and
                  reads the translations from the response (docs/TRANSLATION-FILES.md).
                </p>
                <div class="grid gap-3 sm:grid-cols-[12rem_1fr_auto] sm:items-end">
                  <TextField label="Name" value={name()} onValueChange={setName} />
                  <TextField
                    label="URL"
                    type="url"
                    placeholder="https://tms.example.com/tessera"
                    value={url()}
                    onValueChange={setUrl}
                  />
                  <Button type="submit" disabled={busy() || !name().trim() || !url().trim()}>
                    Add connector
                  </Button>
                </div>
                <FormError message={problem()} />
              </form>
            </Show>
          </>
        )}
      </Show>
      <ConfirmDialog controller={confirm.controller} />
    </Card>
  );
}
