import { createHash } from "node:crypto";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import type { SchemaOp } from "@tessera/core";
import { call, type Remote } from "./api";
import { remoteOf } from "./transfer";

/**
 * `tessera env …` (environments and aliases, ENV-01..03) and `tessera queries …` (persisted
 * queries) over the management API.
 */

export const ENV_USAGE = `Environments:
  tessera env list
      The project's environments and aliases. Needs content:read.
  tessera env clone <from> <apiId> [--display-name <name>] [--content] [--versions] [--no-wait]
      Copies an environment's schema and settings (with --content its entries and assets, with
      --versions their history) into a new environment, and waits for the copy. Needs
      settings:write.
  tessera env promote <alias> <environment>
      Points an alias (e.g. production) at an environment; creates the alias when it's new.
  tessera env rollback <alias>
      Points an alias back at the environment it pointed at before.
  tessera env diff <from> <to> [--changeset]
      What would change in <to>'s schema to match <from>'s; with --changeset, saves that as a
      draft changeset in <to> to review and apply in the Studio (needs schema:write).

Persisted queries:
  tessera queries push <file.graphql|dir>... [--prune] [--manifest <out.json>]
      Registers each file's query under the SHA-256 of its text, named after the file. --prune
      deletes registered queries that aren't pushed; --manifest writes { name: hash }. Needs
      settings:write.
  tessera queries list`;

interface Environment {
  id: string;
  apiId: string;
  displayName: string;
  isPrimary: boolean;
  schemaVersion: number;
  aliases: string[];
}

interface Clone {
  id: string;
  status: "running" | "done" | "failed";
  phase: string;
  copied: Record<string, number>;
  error?: string;
}

const post = <T>(remote: Remote, path: string, body: unknown) =>
  call<T>(remote, `/management/v1/${path}`, { method: "POST", body: JSON.stringify(body) });

export async function runEnv(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      url: { type: "string" },
      token: { type: "string" },
      "display-name": { type: "string" },
      content: { type: "boolean", default: false },
      versions: { type: "boolean", default: false },
      "no-wait": { type: "boolean", default: false },
      changeset: { type: "boolean", default: false },
    },
  });
  const remote = remoteOf(values);
  const [command, first, second] = positionals;
  if (command === "list") {
    const { environments, aliases } = await call<{
      environments: Environment[];
      aliases: { name: string; environment: string; previousEnvironment: string | null }[];
    }>(remote, "/management/v1/environments");
    for (const environment of environments) {
      const tags = [
        ...(environment.isPrimary ? ["primary"] : []),
        ...environment.aliases.map((alias) => `alias ${alias}`),
      ];
      console.log(
        `${environment.apiId.padEnd(20)} ${environment.displayName.padEnd(24)} schema v${environment.schemaVersion}${tags.length > 0 ? `  (${tags.join(", ")})` : ""}`,
      );
    }
    for (const alias of aliases) {
      console.log(
        `alias ${alias.name} → ${alias.environment}${alias.previousEnvironment ? ` (before: ${alias.previousEnvironment})` : ""}`,
      );
    }
    return 0;
  }
  if (command === "clone" && first && second) {
    const started = await post<{ environment: { apiId: string }; clone: Clone }>(
      remote,
      "environments/clone",
      {
        from: first,
        apiId: second,
        ...(values["display-name"] ? { displayName: values["display-name"] } : {}),
        includeContent: values.content,
        includeVersions: values.versions,
      },
    );
    console.log(`Cloning ${first} into ${started.environment.apiId}…`);
    let clone = started.clone;
    while (clone.status === "running" && !values["no-wait"]) {
      await sleep(2000);
      clone = (
        await call<{ clone: Clone }>(
          remote,
          `/management/v1/environments/clone?id=${encodeURIComponent(clone.id)}`,
        )
      ).clone;
      const copied = Object.entries(clone.copied)
        .map(([kind, count]) => `${count} ${kind}`)
        .join(", ");
      console.log(`  ${clone.phase}${copied ? `: ${copied}` : ""}`);
    }
    if (clone.status === "failed") {
      console.error(`The clone failed: ${clone.error ?? "unknown error"}`);
      return 1;
    }
    console.log(
      clone.status === "done"
        ? `${started.environment.apiId} is ready.`
        : `Still copying; check with \`tessera env list\`.`,
    );
    return 0;
  }
  if ((command === "promote" && first && second) || (command === "rollback" && first)) {
    const result = await post<{
      alias: string;
      environment: string;
      previousEnvironment: string | null;
    }>(
      remote,
      `aliases/${command}`,
      command === "promote" ? { alias: first, environment: second } : { alias: first },
    );
    console.log(
      `${result.alias} → ${result.environment}${result.previousEnvironment ? ` (was ${result.previousEnvironment}; \`tessera env rollback ${result.alias}\` undoes it)` : ""}`,
    );
    return 0;
  }
  if (command === "diff" && first && second) {
    if (values.changeset) {
      const result = await post<{ changesetId: string | null; ops: number; destructive?: boolean }>(
        remote,
        "schema/diff",
        { from: first, to: second, title: `Match ${first}` },
      );
      console.log(
        result.changesetId
          ? `Saved ${result.ops} change(s) as a draft changeset in ${second} (${result.changesetId})${result.destructive ? "; some delete or move content" : ""}. Review and apply it in the Studio.`
          : `${second}'s schema already matches ${first}'s.`,
      );
      return 0;
    }
    const diff = await call<{ ops: SchemaOp[]; changes: string[]; destructive: boolean }>(
      remote,
      `/management/v1/schema/diff?${new URLSearchParams({ from: first, to: second })}`,
    );
    if (diff.ops.length === 0) {
      console.log(`${second}'s schema already matches ${first}'s.`);
      return 0;
    }
    console.log(`To match ${first}, ${second}'s schema would change:`);
    for (const line of diff.changes) console.log(`  ${line}`);
    if (diff.destructive) console.log("\nSome of these delete or move content.");
    return 0;
  }
  console.error(ENV_USAGE);
  return 1;
}

/** The .graphql files among `paths`, directories expanded, in name order. */
async function graphqlFiles(paths: string[]): Promise<string[]> {
  const files: string[] = [];
  for (const path of paths) {
    if ((await stat(path)).isDirectory()) {
      const names = (await readdir(path)).filter((name) => extname(name) === ".graphql").sort();
      files.push(...names.map((name) => join(path, name)));
    } else files.push(path);
  }
  return files;
}

export async function runQueries(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      url: { type: "string" },
      token: { type: "string" },
      prune: { type: "boolean", default: false },
      manifest: { type: "string" },
    },
  });
  const remote = remoteOf(values);
  const [command, ...paths] = positionals;
  if (command === "list") {
    const { queries, lockdown } = await call<{
      queries: { hash: string; name: string | null; createdAt: string }[];
      lockdown: boolean;
    }>(remote, "/management/v1/persisted-queries");
    for (const query of queries) console.log(`${query.name ?? "(unnamed)"}\t${query.hash}`);
    console.log(`${queries.length} persisted queries; lockdown ${lockdown ? "on" : "off"}.`);
    return 0;
  }
  if (command !== "push" || paths.length === 0) {
    console.error(ENV_USAGE);
    return 1;
  }
  const files = await graphqlFiles(paths);
  if (files.length === 0) {
    console.error("No .graphql files to push.");
    return 1;
  }
  if (files.length > 200) {
    console.error("Push at most 200 queries at once.");
    return 1;
  }
  const queries = await Promise.all(
    files.map(async (file) => {
      const query = await readFile(file, "utf8");
      return {
        query,
        name: basename(file, extname(file)),
        hash: createHash("sha256").update(query, "utf8").digest("hex"),
      };
    }),
  );
  const result = await post<{
    registered: { hash: string; name: string | null; created: boolean }[];
    pruned: string[];
    lockdown: boolean;
  }>(remote, "persisted-queries", { queries, prune: values.prune });
  for (const query of result.registered) {
    console.log(`${query.created ? "+" : "="} ${query.name ?? "(unnamed)"}\t${query.hash}`);
  }
  for (const hash of result.pruned) console.log(`- ${hash}`);
  if (values.manifest) {
    const manifest = Object.fromEntries(queries.map((query) => [query.name, query.hash]));
    await writeFile(values.manifest, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`Wrote ${values.manifest}.`);
  }
  return 0;
}
