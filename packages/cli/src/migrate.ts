import {
  describeValue,
  diffEntryData,
  isDeepEqual,
  type ModelDef,
  type SchemaSnapshot,
} from "@tessera-cms/core";
import { call, type Remote } from "@tessera-cms/management";
import type {
  EntryData,
  ForEachEntryOptions,
  Migration,
  MigrationEntry,
  MigrationHelpers,
  MigrationPatch,
} from "./migrationSdk";

/**
 * Runs a migration against the management API: a model's entries a page at a time, each page's
 * changes written as one batch and checkpointed, so an interrupted run resumes where it stopped.
 * A dry run reads the same pages and prints every change instead of writing it.
 */

export interface MigrationCounts {
  seen: number;
  changed: number;
  created: number;
  failed: number;
  republished: number;
}

export interface MigrationRun {
  id: string;
  name: string;
  checksum: string;
  status: "running" | "applied" | "abandoned";
  checkpoint: string | null;
  counts: MigrationCounts;
  startedAt: string;
  appliedAt: string | null;
}

/** An entry as `GET /management/v1/migrations/entries` returns it: its DRAFT per locale. */
export interface RemoteMigrationEntry {
  id: string;
  model: string;
  createdAt: string;
  updatedAt: string;
  locales: Record<string, EntryData>;
  stages: string[];
  unchanged: string[];
}

export interface MigrationWrite {
  entryId: string;
  patches: { locale: string; data: EntryData }[];
  republish: boolean;
}

export interface MigrationCreate {
  model: string;
  locale?: string;
  data: EntryData;
  publish?: string[];
}

/** The management API a migration runs against; tests pass a fake. */
export interface MigrationApi {
  schema(): Promise<{ snapshot: SchemaSnapshot }>;
  runs(): Promise<{ migrations: MigrationRun[] }>;
  start(body: {
    name: string;
    checksum: string;
    force: boolean;
  }): Promise<{ action: "start" | "resume" | "skip"; run: MigrationRun }>;
  checkpoint(body: {
    runId: string;
    checkpoint: string;
    counts: MigrationCounts;
  }): Promise<unknown>;
  finish(body: { runId: string; counts: MigrationCounts }): Promise<{ run: MigrationRun }>;
  entries(
    model: string,
    cursor: string | null,
    limit: number,
  ): Promise<{ entries: RemoteMigrationEntry[]; continueCursor: string; isDone: boolean }>;
  write(writes: MigrationWrite[]): Promise<{
    results: {
      entryId: string;
      status: "updated" | "failed";
      republished: string[];
      error?: string;
    }[];
  }>;
  create(creates: MigrationCreate[]): Promise<{
    results: { status: "created" | "failed"; entryId?: string; error?: string }[];
  }>;
}

const post = <T>(remote: Remote, path: string, body: unknown) =>
  call<T>(remote, `/management/v1/migrations/${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  });

/** The migration API over HTTP, as the token. */
export function httpMigrationApi(remote: Remote): MigrationApi {
  return {
    schema: () => call(remote, "/management/v1/schema"),
    runs: () => call(remote, "/management/v1/migrations"),
    start: (body) => post(remote, "start", body),
    checkpoint: (body) => post(remote, "checkpoint", body),
    finish: (body) => post(remote, "finish", body),
    entries: (model, cursor, limit) =>
      call(
        remote,
        `/management/v1/migrations/entries?${new URLSearchParams({
          model,
          limit: String(limit),
          ...(cursor ? { cursor } : {}),
        })}`,
      ),
    write: (writes) => post(remote, "write", { writes }),
    create: (creates) => post(remote, "create", { creates }),
  };
}

export interface RunOptions {
  /** The name the run is recorded under. */
  name: string;
  /** SHA-256 of the migration file: a changed file is a new run. */
  checksum: string;
  dryRun: boolean;
  /** Run again even when it was applied. */
  force: boolean;
  /** Overrides the migration's own `republish`. */
  republish?: boolean | undefined;
  /** Entries per page and per write batch (at most 50). */
  batchSize: number;
  print: (line: string) => void;
}

export interface RunResult {
  status: "applied" | "skipped" | "dry-run";
  counts: MigrationCounts;
}

/** Where a run is: the helper call it's in, the page cursor there, and the entries it created. */
interface Checkpoint {
  step: number;
  cursor: string | null;
  created: Record<string, string>;
}

const short = (text: string) => (text.length > 80 ? `${text.slice(0, 77)}…` : text);

/** The fields of `patch` that change something in `data`. */
function effectivePatch(data: EntryData, patch: EntryData): EntryData {
  return Object.fromEntries(
    Object.entries(patch).filter(([key, value]) => !isDeepEqual(data[key] ?? null, value ?? null)),
  );
}

/** Runs `migration`; see `RunOptions`. */
export async function runMigration(
  api: MigrationApi,
  migration: Migration,
  options: RunOptions,
): Promise<RunResult> {
  const { print, dryRun } = options;
  const batchSize = Math.min(Math.max(options.batchSize, 1), 50);
  const republish = options.republish ?? migration.republish ?? false;
  const counts: MigrationCounts = { seen: 0, changed: 0, created: 0, failed: 0, republished: 0 };
  let state: Checkpoint = { step: 0, cursor: null, created: {} };
  let runId: string | null = null;

  if (!dryRun) {
    const started = await api.start({
      name: options.name,
      checksum: options.checksum,
      force: options.force,
    });
    if (started.action === "skip") {
      print(
        `${options.name}: applied ${started.run.appliedAt ?? ""}; skipped (--force runs it again).`,
      );
      return { status: "skipped", counts: started.run.counts };
    }
    runId = started.run.id;
    if (started.action === "resume" && started.run.checkpoint) {
      state = JSON.parse(started.run.checkpoint) as Checkpoint;
      Object.assign(counts, started.run.counts);
      print(`${options.name}: resuming an interrupted run.`);
    }
  }
  const save = async () => {
    if (runId) {
      await api.checkpoint({ runId, checkpoint: JSON.stringify(state), counts: { ...counts } });
    }
  };

  const { snapshot } = await api.schema();
  const modelOf = (apiId: string): ModelDef => {
    const model = snapshot.models.find((candidate) => candidate.apiId === apiId);
    if (!model) throw new Error(`There's no model "${apiId}"`);
    return model;
  };
  /** The entry's title, for output. */
  const titleOf = (model: ModelDef, data: EntryData) => {
    const field = model.fields.find((candidate) => candidate.id === model.titleFieldId);
    const value = field ? data[field.apiId] : undefined;
    return typeof value === "string" && value ? ` ${JSON.stringify(short(value))}` : "";
  };

  let step = 0;
  const helpers: MigrationHelpers = {
    dryRun,
    log: print,
    async forEachEntry(modelApiId, fn, entryOptions: ForEachEntryOptions = {}) {
      const index = step++;
      if (index < state.step) return;
      const model = modelOf(modelApiId);
      let cursor = index === state.step ? state.cursor : null;
      for (;;) {
        const page = await api.entries(model.apiId, cursor, batchSize);
        const writes: MigrationWrite[] = [];
        for (const remote of page.entries) {
          const patches: MigrationWrite["patches"] = [];
          let visited = false;
          for (const [locale, data] of Object.entries(remote.locales)) {
            if (entryOptions.locales && !entryOptions.locales.includes(locale)) continue;
            const entry: MigrationEntry = {
              id: remote.id,
              model: remote.model,
              locale,
              data: structuredClone(data),
              stages: remote.stages,
              unchanged: remote.unchanged.length > 0,
              createdAt: remote.createdAt,
              updatedAt: remote.updatedAt,
            };
            if (entryOptions.filter && !entryOptions.filter(entry)) continue;
            visited = true;
            const result: MigrationPatch = await fn(entry);
            if (!result) continue;
            const patch = effectivePatch(data, result);
            if (Object.keys(patch).length === 0) continue;
            patches.push({ locale, data: patch });
            if (dryRun) {
              print(`~ ${model.apiId} ${remote.id}${titleOf(model, data)} [${locale}]`);
              const after = { ...data, ...patch };
              const unknown = Object.keys(patch).filter(
                (key) => !model.fields.some((field) => field.apiId === key),
              );
              for (const change of diffEntryData(model, snapshot, data, after)) {
                const field = model.fields.find((candidate) => candidate.id === change.fieldId);
                if (!field) continue;
                const mark =
                  change.change === "added" ? "+" : change.change === "removed" ? "-" : "~";
                print(
                  `    ${mark} ${change.apiId}: ${short(describeValue(field, snapshot, change.before))} → ${short(describeValue(field, snapshot, change.after))}`,
                );
              }
              for (const key of unknown) print(`    ! ${key}: ${model.apiId} has no such field`);
            }
          }
          if (visited) counts.seen++;
          if (patches.length === 0) continue;
          if (dryRun) {
            counts.changed++;
            if (republish && remote.unchanged.length > 0) counts.republished++;
          } else writes.push({ entryId: remote.id, patches, republish });
        }
        if (writes.length > 0) {
          const { results } = await api.write(writes);
          for (const result of results) {
            if (result.status === "failed") {
              counts.failed++;
              print(`! ${model.apiId} ${result.entryId}: ${result.error ?? "failed"}`);
              continue;
            }
            counts.changed++;
            if (result.republished.length > 0) counts.republished++;
          }
        }
        if (page.isDone) {
          state = { ...state, step: index + 1, cursor: null };
          await save();
          return;
        }
        cursor = page.continueCursor;
        state = { ...state, step: index, cursor };
        await save();
      }
    },
    async createEntry(modelApiId, data, createOptions = {}) {
      const index = step++;
      if (index < state.step) return state.created[index] ?? null;
      const model = modelOf(modelApiId);
      const publish =
        createOptions.publish === true
          ? ["PUBLISHED"]
          : Array.isArray(createOptions.publish)
            ? createOptions.publish
            : [];
      if (dryRun) {
        print(
          `+ ${model.apiId}${titleOf(model, data)}${publish.length > 0 ? ` (published to ${publish.join(", ")})` : ""}`,
        );
        for (const [key, value] of Object.entries(data)) {
          const field = model.fields.find((candidate) => candidate.apiId === key);
          print(
            `    + ${key}: ${short(field ? describeValue(field, snapshot, value) : JSON.stringify(value))}`,
          );
        }
        counts.created++;
        return null;
      }
      const { results } = await api.create([
        {
          model: model.apiId,
          data,
          ...(createOptions.locale ? { locale: createOptions.locale } : {}),
          ...(publish.length > 0 ? { publish } : {}),
        },
      ]);
      const [result] = results;
      if (result?.status !== "created" || !result.entryId) {
        throw new Error(`Creating a ${model.apiId} failed: ${result?.error ?? "no answer"}`);
      }
      counts.created++;
      state = {
        step: index + 1,
        cursor: null,
        created: { ...state.created, [index]: result.entryId },
      };
      await save();
      return result.entryId;
    },
  };

  if ("transform" in migration) {
    await helpers.forEachEntry(migration.model, (entry) => migration.transform(entry), {
      ...(migration.filter ? { filter: migration.filter } : {}),
      ...(migration.locales ? { locales: migration.locales } : {}),
    });
  } else {
    await migration.run(helpers);
  }

  const summary = `${counts.seen} seen, ${counts.changed} changed, ${counts.created} created, ${counts.failed} failed, ${counts.republished} republished`;
  if (dryRun || !runId) {
    print(`${options.name} (dry run, nothing written): ${summary}.`);
    return { status: "dry-run", counts };
  }
  await api.finish({ runId, counts: { ...counts } });
  print(`${options.name}: applied. ${summary}.`);
  return { status: "applied", counts };
}
