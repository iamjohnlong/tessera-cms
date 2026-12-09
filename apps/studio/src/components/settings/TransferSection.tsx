import { Link } from "@tanstack/solid-router";
import { useConvex } from "@tessera/convex-solid";
import {
  addAssetFile,
  type Bundle,
  type BundleAsset,
  type BundleEntry,
  type BundleTerm,
  bundleFiles,
  makeManifest,
  zipFiles,
} from "@tessera/importers";
import { Button, Card, Icon, SwitchField } from "@tessera/ui";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Show } from "solid-js";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { CopyButton, SettingsSection } from "./parts";

/** Where the deployment serves HTTP actions; the CLI talks to the management API there. */
const SITE_URL = import.meta.env.VITE_CONVEX_SITE_URL as string | undefined;

/** Other systems `tessera import --from` reads, with what to give it. */
const SOURCES = [
  {
    name: "Contentful",
    from: "contentful",
    input: "./export.json",
    what: "contentful space export",
  },
  { name: "Sanity", from: "sanity", input: "./production.tar.gz", what: "sanity dataset export" },
  { name: "WordPress", from: "wordpress", input: "./site.xml", what: "Tools → Export (WXR)" },
  {
    name: "Strapi 5",
    from: "strapi",
    input: "--source-url https://cms… --source-token …",
    what: "REST API, full-access token",
  },
  {
    name: "Payload",
    from: "payload",
    input: "--payload-config config.json --source-url https://cms…",
    what: "REST API or a JSON dump",
  },
  {
    name: "Hygraph",
    from: "hygraph",
    input: "--source-url https://…/content/…/master --source-token …",
    what: "Content API, token that reads drafts",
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
      toast(`Export failed: ${toAppError(error).message}`);
    }
  };

  const status = () => {
    const current = progress();
    switch (current.phase) {
      case "entries":
        return `Reading entries… ${current.done}`;
      case "assets":
        return `Reading assets… ${current.done}`;
      case "files":
        return `Downloading files ${current.done} of ${current.total}`;
      case "done":
        return `Exported ${current.entries} entries and ${current.assets} assets (${(current.bytes / 1024 / 1024).toFixed(1)} MB).`;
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
      title="Import & export"
      description={`Move ${workspace().environment.displayName}'s schema and content between projects, or bring it in from another CMS, as a Tessera bundle: a .zip with the schema, locales, entries in every stage and the asset files.`}
    >
      <Card
        title="Export"
        description="A .zip of this environment, built in your browser. For large ones, use tessera export."
        actions={
          <Button variant="solid" size="sm" disabled={busy()} onClick={() => void runExport()}>
            <Icon name={busy() ? "clock" : "arrowDown"} class="size-4" />
            {busy() ? "Exporting…" : "Export bundle"}
          </Button>
        }
      >
        <div class="flex flex-col gap-4">
          <SwitchField
            name="include-files"
            label="Include asset files"
            description="Without them, the bundle links to the files in this deployment."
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
        title="Import"
        description="Imports run from the command line with an API token, in batches that resume where they stopped when run again."
      >
        <ol class="m-0 flex list-none flex-col gap-4 p-0 text-sm">
          <li class="flex gap-3">
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand">
              1
            </span>
            <div class="flex min-w-0 flex-col gap-1">
              <span class="font-medium">Create an API token for this environment</span>
              <span class="text-[0.8125rem] text-muted">
                With every write permission and “Change the schema”, under{" "}
                <Link
                  to="/projects/$slug/settings"
                  params={{ slug: workspace().project.slug }}
                  search={(prev) => ({ ...prev, section: "api-tokens" })}
                  class="link"
                >
                  API tokens
                </Link>
                .
              </span>
            </div>
          </li>
          <li class="flex gap-3">
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand">
              2
            </span>
            <div class="flex min-w-0 flex-1 flex-col gap-2">
              <span class="font-medium">Check, then import the bundle</span>
              <span class="text-[0.8125rem] text-muted">
                --dry-run shows the models and fields it adds and checks every entry; without it,
                the import asks before changing anything. Missing locales are left out: add them
                under Locales first.
              </span>
              <div class="relative">
                <pre class="m-0 overflow-x-auto rounded-lg border border-line bg-canvas px-3 py-2.5 pr-10 font-mono text-xs leading-5 text-ink">
                  {cli()}
                </pre>
                <div class="absolute top-1.5 right-1.5">
                  <CopyButton
                    value={cli()}
                    label="Copy the import command"
                    copied="Command copied"
                  />
                </div>
              </div>
            </div>
          </li>
        </ol>
      </Card>

      <Card
        title="From another CMS"
        description="tessera import --from converts another system's export into a bundle and imports it; add --out bundle.zip to only convert. The Copilot can also propose models from a pasted export."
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
                <code class="block overflow-x-auto font-mono text-xs whitespace-nowrap text-muted">
                  tessera import --from {source.from} {source.input}
                </code>
              </li>
            )}
          </For>
        </ul>
      </Card>
    </SettingsSection>
  );
}
