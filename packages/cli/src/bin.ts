import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { describeOp, SchemaError } from "@tessera/core";
import { ApiError, applyPlan, fetchSchema, type Remote } from "./api";
import { printConfig } from "./codegen";
import { ConfigError, resolveConfig } from "./config";
import { loadConfig } from "./load";
import { planSchema } from "./plan";
import { runExport, runImport, TRANSFER_USAGE } from "./transfer";

const USAGE = `Usage: tessera <command> [options]

Commands:
  pull     Write the environment's schema to the config file
  plan     Show what apply would change
  apply    Change the environment's schema to match the config file
  export   Write the environment's schema and content as a bundle
  import   Import a bundle, or another CMS's export, into the environment

Options:
  --config <path>  The config file (default: tessera.config.ts)
  --url <url>      The deployment's HTTP actions URL (default: $TESSERA_URL)
  --token <token>  An API token for the environment (default: $TESSERA_TOKEN); apply needs one
                   that can change the schema
  --yes            Apply changes that delete or move content without asking
  --force          Let pull overwrite an existing config file
  --help           Show this help

${TRANSFER_USAGE}`;

async function main(argv: string[]): Promise<number> {
  if (argv[0] === "export" || argv[0] === "import") {
    if (argv.includes("--help")) {
      console.log(TRANSFER_USAGE);
      return 0;
    }
    return argv[0] === "export" ? await runExport(argv.slice(1)) : await runImport(argv.slice(1));
  }
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      config: { type: "string", default: "tessera.config.ts" },
      url: { type: "string" },
      token: { type: "string" },
      yes: { type: "boolean", default: false },
      force: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  const [command] = positionals;
  if (values.help || !command) {
    console.log(USAGE);
    return values.help ? 0 : 1;
  }
  if (command !== "pull" && command !== "plan" && command !== "apply") {
    console.error(`Unknown command "${command}".\n\n${USAGE}`);
    return 1;
  }
  const url = values.url ?? process.env.TESSERA_URL;
  const token = values.token ?? process.env.TESSERA_TOKEN;
  if (!url || !token) {
    console.error(
      "Set the deployment URL and a token: --url and --token, or TESSERA_URL and TESSERA_TOKEN.",
    );
    return 1;
  }
  const remote: Remote = { url, token };
  const configPath = resolve(values.config);
  const live = await fetchSchema(remote);
  const where = `${live.project ?? "project"}/${live.environment}`;

  if (command === "pull") {
    if (existsSync(configPath) && !values.force) {
      console.error(`${values.config} exists; pass --force to overwrite it.`);
      return 1;
    }
    await writeFile(configPath, printConfig(live.snapshot));
    console.log(
      `Wrote the schema of ${where} (version ${live.schemaVersion}) to ${values.config}.`,
    );
    return 0;
  }

  const desired = resolveConfig(await loadConfig(configPath), live.snapshot);
  const plan = planSchema(live.snapshot, desired);
  if (plan.ops.length === 0) {
    console.log(`${where} already matches ${values.config}.`);
    return 0;
  }
  console.log(`Changes to ${where} (schema version ${live.schemaVersion}):`);
  for (const op of plan.ops) console.log(`  ${describeOp(op, live.snapshot, desired)}`);
  if (plan.destructive.length > 0) {
    console.log(`\n${plan.destructive.length} change(s) delete or move content.`);
  }
  if (command === "plan") return 0;

  if (plan.destructive.length > 0 && !values.yes) {
    if (!process.stdin.isTTY) {
      console.error("Refusing to delete or move content without --yes.");
      return 1;
    }
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await prompt.question(`Type "${live.environment}" to apply anyway: `);
    prompt.close();
    if (answer.trim() !== live.environment) {
      console.error("Not applied.");
      return 1;
    }
  }
  const result = await applyPlan(remote, {
    baseSchemaVersion: live.schemaVersion,
    ops: plan.ops,
    title: `Schema as code: ${plan.ops.length} change(s) from ${values.config}`,
    confirmDestructive: plan.destructive.length > 0,
  });
  console.log(`Applied: ${where} is at schema version ${result.schemaVersion}.`);
  return 0;
}

/** What went wrong, in a line or two: the API's or the config's words, not a stack trace. */
function explain(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "STALE_CHANGESET") {
      return "The schema changed while planning. Run the command again.";
    }
    const issues = Array.isArray(error.details)
      ? `\n${error.details.map((issue) => `  ${JSON.stringify(issue)}`).join("\n")}`
      : "";
    return `${error.code}: ${error.message}${issues}`;
  }
  if (error instanceof SchemaError) {
    return `The config describes an invalid schema:\n${error.issues
      .map((issue) => `  ${issue.path}: ${issue.message}`)
      .join("\n")}`;
  }
  if (error instanceof ConfigError) return error.message;
  return error instanceof Error ? error.message : String(error);
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(explain(error));
    process.exitCode = 1;
  },
);
