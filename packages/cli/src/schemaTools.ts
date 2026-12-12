import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  EMPTY_SNAPSHOT,
  lintSchema,
  lintSummary,
  type SchemaImportResolution,
  type SchemaLintFinding,
  type SchemaSnapshot,
} from "@tessera-cms/core";
import { call, fetchSchema, type Remote } from "@tessera-cms/management";
import { resolveConfig } from "./config";
import { loadConfig } from "./load";
import { remoteOf } from "./transfer";

export const SCHEMA_USAGE = `Schema health and import:
  tessera lint [--live] [--config <path>]
      Lints the schema the config file describes; with --live, or without a config file, the
      environment's schema with its entry counts. Prints each finding with a hint, and exits
      with 1 when there are errors.
  tessera schema import (--template <id> | --from <project>/<env>) --items <apiId,...>
                        [--rename <apiId>=<newApiId>]... [--merge <apiId>]... [--dry-run]
      Copies models, components, enumerations and taxonomies, with what they need, into the
      token's environment as a draft changeset to review in the Studio (Schema → Proposed
      changes). Copies get new ids. A taken name is renamed with a number suffix, renamed as
      given (--rename), or merged into the existing element (--merge: adds missing fields).
      --from reads the source with its own token: --from-token or $TESSERA_FROM_TOKEN (and
      --from-url, default --url). The token needs schema:write, except for --dry-run.`;

const SEVERITY_LABEL = { error: "error  ", warning: "warning", info: "note   " } as const;

/** A finding as two lines: severity, where and what; then how to fix it. */
function printFinding(finding: SchemaLintFinding) {
  console.log(`${SEVERITY_LABEL[finding.severity]} ${finding.target}: ${finding.message}`);
  console.log(`        ${finding.hint}${finding.fix ? ` (fix: ${finding.fix.title})` : ""}`);
}

/** `tessera lint`: 1 when the schema has errors. */
export async function runLint(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      config: { type: "string", default: "tessera.config.ts" },
      url: { type: "string" },
      token: { type: "string" },
      live: { type: "boolean", default: false },
    },
  });
  const configPath = resolve(values.config);
  let findings: SchemaLintFinding[];
  let where: string;
  if (!values.live && existsSync(configPath)) {
    const config = await loadConfig(configPath);
    if (!config.models) {
      console.error(`${values.config} declares no models; lint the environment with --live.`);
      return 1;
    }
    // Ids don't matter to the rules, so the config resolves on its own.
    findings = lintSchema(
      resolveConfig(
        {
          models: config.models,
          enumerations: config.enumerations,
          taxonomies: config.taxonomies,
        },
        EMPTY_SNAPSHOT,
      ),
    );
    where = values.config;
  } else {
    const live = await call<{
      project: string | null;
      environment: string;
      findings: SchemaLintFinding[];
    }>(remoteOf(values), "/management/v1/schema/lint");
    findings = live.findings;
    where = `${live.project ?? "project"}/${live.environment}`;
  }
  for (const finding of findings) printFinding(finding);
  const summary = lintSummary(findings);
  console.log(
    findings.length === 0
      ? `${where}: no findings.`
      : `${where}: ${summary.error} error(s), ${summary.warning} warning(s), ${summary.info} note(s).`,
  );
  return summary.error > 0 ? 1 : 0;
}

interface ImportResponse {
  items: {
    kind: string;
    apiId: string;
    action: "create" | "rename" | "merge";
    targetApiId: string;
    dependency: boolean;
    adds: string[];
  }[];
  changesetId?: string;
}

/** `tessera schema import`: a draft changeset in the token's environment. */
export async function runSchema(argv: string[]): Promise<number> {
  const [subcommand, ...rest] = argv;
  if (subcommand !== "import") {
    console.error(`Unknown schema command "${subcommand ?? ""}".\n\n${SCHEMA_USAGE}`);
    return 1;
  }
  const { values } = parseArgs({
    args: rest,
    options: {
      url: { type: "string" },
      token: { type: "string" },
      template: { type: "string" },
      from: { type: "string" },
      "from-token": { type: "string" },
      "from-url": { type: "string" },
      items: { type: "string" },
      rename: { type: "string", multiple: true, default: [] },
      merge: { type: "string", multiple: true, default: [] },
      title: { type: "string" },
      "dry-run": { type: "boolean", default: false },
    },
  });
  const items = (values.items ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (items.length === 0 || (values.template === undefined) === (values.from === undefined)) {
    console.error(`Name a source (--template or --from) and --items.\n\n${SCHEMA_USAGE}`);
    return 1;
  }
  const resolutions: Record<string, SchemaImportResolution> = {};
  for (const rename of values.rename) {
    const [apiId, to] = rename.split("=");
    if (!apiId || !to) {
      console.error(`--rename takes <apiId>=<newApiId>, not "${rename}".`);
      return 1;
    }
    resolutions[apiId] = { action: "rename", apiId: to };
  }
  for (const apiId of values.merge) resolutions[apiId] = { action: "merge" };

  const remote = remoteOf(values);
  let snapshot: SchemaSnapshot | undefined;
  if (values.from !== undefined) {
    const token = values["from-token"] ?? process.env.TESSERA_FROM_TOKEN;
    if (!token) {
      console.error("Reading --from needs a token of that environment: --from-token.");
      return 1;
    }
    const source: Remote = { url: values["from-url"] ?? remote.url, token };
    const schema = await fetchSchema(source);
    const name = `${schema.project ?? "project"}/${schema.environment}`;
    if (name !== values.from) {
      console.error(`--from-token reads ${name}, not ${values.from}.`);
      return 1;
    }
    snapshot = schema.snapshot;
  }
  const result = await call<ImportResponse>(remote, "/management/v1/schema/import", {
    method: "POST",
    body: JSON.stringify({
      ...(values.template !== undefined ? { template: values.template } : { snapshot }),
      items,
      resolutions,
      ...(values.title !== undefined ? { title: values.title } : {}),
      dryRun: values["dry-run"],
    }),
  });
  for (const item of result.items) {
    const what = `${item.kind} ${item.apiId}`;
    const note = item.dependency ? " (needed by the items picked)" : "";
    if (item.action === "create") console.log(`  + ${what}${note}`);
    else if (item.action === "rename") console.log(`  + ${what} as ${item.targetApiId}${note}`);
    else {
      const adds = item.adds.length > 0 ? `adds ${item.adds.join(", ")}` : "nothing to add";
      console.log(`  ~ ${what} merged into ${item.targetApiId}: ${adds}${note}`);
    }
  }
  console.log(
    result.changesetId
      ? "Proposed as a draft changeset: review and apply it in the Studio under Schema → Proposed changes."
      : "Dry run: nothing was proposed.",
  );
  return 0;
}
