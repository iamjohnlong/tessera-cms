import { Link } from "@tanstack/solid-router";
import { useConvex } from "@tessera-cms/convex-solid";
import {
  addAssetFile,
  type Bundle,
  type BundleAsset,
  type BundleEntry,
  type BundleTerm,
  bundleFiles,
  makeManifest,
  zipFiles,
} from "@tessera-cms/importers";
import { Button, Card, Icon, SwitchField } from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Show } from "solid-js";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { CopyButton, SettingsSection } from "./parts";

/** Where the deployment serves HTTP actions; the CLI talks to the management API there. */
const SITE_URL = import.meta.env.VITE_CONVEX_SITE_URL as string | undefined;

/** Other systems `tessera import --from` reads, with what to give it. */
const SOURCES = [
  {
    get name() {
      return t("transferSection.contentful");
    },
    from: "contentful",
    input: "./export.json",
    get what() {
      return t("transferSection.contentfulSpaceExport");
    },
  },
  {
    get name() {
      return t("transferSection.sanity");
    },
    from: "sanity",
    input: "./production.tar.gz",
    get what() {
      return t("transferSection.sanityDatasetExport");
    },
  },
  {
    name: "WordPress",
    from: "wordpress",
    input: "./site.xml",
    get what() {
      return t("transferSection.toolsExportWxr");
    },
  },
  {
    get name() {
      return t("transferSection.strapi5");
    },
    from: "strapi",
    input: "--source-url https://cms… --source-token …",
    get what() {
      return t("transferSection.restApiFullAccessToken");
    },
  },
  {
    get name() {
      return t("transferSection.payload");
    },
    from: "payload",
    input: "--payload-config config.json --source-url https://cms…",
    get what() {
      return t("transferSection.restApiOrAJsonDump");
    },
  },
  {
    get name() {
      return t("transferSection.hygraph");
    },
    from: "hygraph",
    input: "--source-url https://…/content/…/master --source-token …",
    get what() {
      return t("transferSection.contentApiTokenThatReadsDrafts");
    },
  },
];

type Progress =
  | { phase: "idle" }
  | { phase: "entries" | "assets"; done: number; total?: number }
  | { phase: "files"; done: number; total: number }
  | { phase: "done"; entries: number; assets: number; bytes: number };

const PAGE = 100;

/**
 * Settings → Import & export: downloads the environment as a Tessera bundle, built in the
 * browser page by page, and explains importing with the CLI.
 */
export function TransferSection() {
  const workspace = useWorkspace();
  const client = useConvex();
  const [includeFiles, setIncludeFiles] = createSignal(true);
  const [progress, setProgress] = createSignal<Progress>({ phase: "idle" });
  const busy = () => {
    const phase = progress().phase;
    return phase !== "idle" && phase !== "done";
  };

  const runExport = async () => {
    const environmentId = workspace().environment._id;
    try {
      setProgress({ phase: "entries", done: 0 });
      const header = await client.query(api.transfer.exportHeader, { environmentId });
      const entries: BundleEntry[] = [];
      for (let cursor: string | null = null; ; ) {
        const page: FunctionReturnType<typeof api.transfer.exportEntriesPage> = await client.query(
          api.transfer.exportEntriesPage,
          {
            environmentId,
            paginationOpts: { cursor, numItems: PAGE },
          },
        );
        entries.push(...page.entries);
        setProgress({ phase: "entries", done: entries.length });
        if (page.isDone) break;
        cursor = page.continueCursor;
      }
      const assets: BundleAsset[] = [];
      for (let cursor: string | null = null; ; ) {
        const page: FunctionReturnType<typeof api.transfer.exportAssetsPage> = await client.query(
          api.transfer.exportAssetsPage,
          {
            environmentId,
            paginationOpts: { cursor, numItems: PAGE },
          },
        );
        assets.push(...page.assets);
        setProgress({ phase: "assets", done: assets.length });
        if (page.isDone) break;
        cursor = page.continueCursor;
      }
      // Taxonomy terms (docs/TAXONOMIES.md): a few pages at most.
      const terms: BundleTerm[] = [];
      for (let cursor: string | null = null; ; ) {
        const page: FunctionReturnType<typeof api.transfer.exportTermsPage> = await client.query(
          api.transfer.exportTermsPage,
          { environmentId, paginationOpts: { cursor, numItems: PAGE } },
        );
        terms.push(...page.terms);
        if (page.isDone) break;
        cursor = page.continueCursor;
      }
      const where = `${header.project ?? workspace().project.slug}/${header.environment}`;
      const bundle: Bundle = {
        manifest: makeManifest(
          {
            kind: "tessera",
            id: `tessera:${where}`,
            ...(header.project ? { project: header.project } : {}),
            environment: header.environment,
            schemaVersion: header.schemaVersion,
          },
          { schema: header.snapshot, entries, assets, terms },
        ),
        schema: header.snapshot,
        environment: header.settings,
        entries,
        assets,
        terms,
        files: {},
      };
      if (includeFiles()) {
        let done = 0;
        for (const asset of assets) {
          const url = asset.url;
          const response = url ? await fetch(url).catch(() => null) : null;
          if (response?.ok) {
            await addAssetFile(bundle, asset, new Uint8Array(await response.arrayBuffer()));
            delete asset.url;
          }
          setProgress({ phase: "files", done: ++done, total: assets.length });
        }
      }
      const zip = zipFiles(bundleFiles(bundle));
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([zip as Uint8Array<ArrayBuffer>], { type: "application/zip" }),
      );
      link.download = `${workspace().project.slug}-${header.environment}-${new Date().toISOString().slice(0, 10)}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      setProgress({
        phase: "done",
        entries: entries.length,
        assets: assets.length,
        bytes: zip.byteLength,
      });
    } catch (error) {
      setProgress({ phase: "idle" });
      toast(t("transferSection.exportFailed", { message: toAppError(error).message }));
    }
  };

  const status = () => {
    const current = progress();
    switch (current.phase) {
      case "entries":
        return t("transferSection.readingEntries", { done: current.done });
      case "assets":
        return t("transferSection.readingAssets", { done: current.done });
      case "files":
        return t("transferSection.downloadingFilesOf", {
          done: current.done,
          total: current.total,
        });
      case "done":
        return t("transferSection.exportedEntriesAndAssetsMb", {
          entries: current.entries,
          assets: current.assets,
          value: (current.bytes / 1024 / 1024).toFixed(1),
        });
      default:
        return "";
    }
  };

  const env = () => workspace().environment.apiId;
  const cli = () =>
    `TESSERA_URL=${SITE_URL ?? "<deployment site URL>"} TESSERA_TOKEN=<token> \\\n  npx tessera import ./bundle.zip --project ${workspace().project.slug} --env ${env()} --dry-run`;

  return (
    <SettingsSection
      id="import-export"
      title={t("transferSection.importExport")}
      description={t("transferSection.moveSSchemaAndContentBetween", {
        displayName: workspace().environment.displayName,
      })}
    >
      <Card
        title={t("common.export")}
        description={t("transferSection.aZipOfThisEnvironmentBuilt")}
        actions={
          <Button variant="solid" size="sm" disabled={busy()} onClick={() => void runExport()}>
            <Icon name={busy() ? "clock" : "arrowDown"} class="size-4" />
            {busy() ? t("common.exporting") : t("transferSection.exportBundle")}
          </Button>
        }
      >
        <div class="flex flex-col gap-4">
          <SwitchField
            name="include-files"
            label={t("transferSection.includeAssetFiles")}
            description={t("transferSection.withoutThemTheBundleLinksTo")}
            checked={includeFiles()}
            onCheckedChange={setIncludeFiles}
            disabled={busy()}
          />
          <Show when={status()}>
            <p role="status" class="flex items-center gap-2 text-[0.8125rem] text-muted">
              <Icon
                name={progress().phase === "done" ? "circleCheck" : "clock"}
                class={`size-4 ${progress().phase === "done" ? "text-emerald-600 dark:text-emerald-400" : ""}`}
              />
              {status()}
            </p>
          </Show>
        </div>
      </Card>

      <Card
        title={t("transferSection.import")}
        description={t("transferSection.importsRunFromTheCommandLine")}
      >
        <ol class="m-0 flex list-none flex-col gap-4 p-0 text-sm">
          <li class="flex gap-3">
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand">
              1
            </span>
            <div class="flex min-w-0 flex-col gap-1">
              <span class="font-medium">{t("transferSection.createAnApiTokenForThis")}</span>
              <span class="text-[0.8125rem] text-muted">
                <Trans
                  message="transferSection.withEveryWritePermissionAndChange"
                  tags={{
                    link: (children) => (
                      <Link
                        to="/projects/$slug/settings"
                        params={{ slug: workspace().project.slug }}
                        search={(prev) => ({ ...prev, section: "api-tokens" })}
                        class="link"
                      >
                        {children}
                      </Link>
                    ),
                  }}
                />
              </span>
            </div>
          </li>
          <li class="flex gap-3">
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand">
              2
            </span>
            <div class="flex min-w-0 flex-1 flex-col gap-2">
              <span class="font-medium">{t("transferSection.checkThenImportTheBundle")}</span>
              <span class="text-[0.8125rem] text-muted">
                {t("transferSection.dryRunShowsTheModelsAnd")}
              </span>
              <div class="relative">
                <pre class="m-0 rounded-lg whitespace-pre-wrap break-all border border-line bg-canvas px-3 py-2.5 pe-10 font-mono text-xs leading-5 text-ink">
                  {cli()}
                </pre>
                <div class="absolute top-1.5 end-1.5">
                  <CopyButton
                    value={cli()}
                    label={t("transferSection.copyTheImportCommand")}
                    copied={t("transferSection.commandCopied")}
                  />
                </div>
              </div>
            </div>
          </li>
        </ol>
      </Card>

      <Card
        title={t("transferSection.fromAnotherCms")}
        description={t("transferSection.tesseraImportFromConvertsAnotherSystems")}
        flush
      >
        <ul class="m-0 list-none divide-y divide-line p-0">
          <For each={SOURCES}>
            {(source) => (
              <li class="flex flex-col gap-1.5 px-5 py-3">
                <div class="flex flex-wrap items-baseline gap-x-2">
                  <span class="text-sm font-medium">{source.name}</span>
                  <span class="text-xs text-muted">{source.what}</span>
                </div>
                <code class="block font-mono text-xs break-all text-muted">
                  {t("transferSection.tesseraImportFrom", {
                    from: source.from,
                    input: source.input,
                  })}
                </code>
              </li>
            )}
          </For>
        </ul>
      </Card>
    </SettingsSection>
  );
}
