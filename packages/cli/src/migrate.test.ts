import { describe, expect, it } from "vitest";
import { blogSnapshot } from "../../core/src/__fixtures__/blog";
import {
  type MigrationApi,
  type MigrationCreate,
  type MigrationRun,
  type MigrationWrite,
  type RemoteMigrationEntry,
  type RunOptions,
  runMigration,
} from "./migrate";
import { defineMigration } from "./migrationSdk";

/** An in-memory management API holding Post entries, recording what's written. */
function fakeApi(entries: RemoteMigrationEntry[], options: { failWriteCall?: number } = {}) {
  const runs: MigrationRun[] = [];
  const writes: MigrationWrite[][] = [];
  const creates: MigrationCreate[] = [];
  const checkpoints: string[] = [];
  let writeCalls = 0;
  const api: MigrationApi = {
    schema: async () => ({ snapshot: blogSnapshot }),
    runs: async () => ({ migrations: runs }),
    async start({ name, checksum, force }) {
      const applied = runs.find((run) => run.name === name && run.status === "applied");
      if (applied && !force) return { action: "skip", run: applied };
      const running = runs.find((run) => run.name === name && run.status === "running");
      if (running && running.checksum === checksum && !force)
        return { action: "resume", run: running };
      if (running) running.status = "abandoned";
      const run: MigrationRun = {
        id: `run_${runs.length + 1}`,
        name,
        checksum,
        status: "running",
        checkpoint: null,
        counts: { seen: 0, changed: 0, created: 0, failed: 0, republished: 0 },
        startedAt: "2026-12-08T00:00:00Z",
        appliedAt: null,
      };
      runs.push(run);
      return { action: "start", run };
    },
    async checkpoint({ runId, checkpoint, counts }) {
      const run = runs.find((candidate) => candidate.id === runId);
      if (!run) throw new Error("no run");
      run.checkpoint = checkpoint;
      run.counts = counts;
      checkpoints.push(checkpoint);
      return { ok: true };
    },
    async finish({ runId, counts }) {
      const run = runs.find((candidate) => candidate.id === runId);
      if (!run) throw new Error("no run");
      Object.assign(run, { status: "applied", counts, appliedAt: "2026-12-08T00:01:00Z" });
      return { run };
    },
    async entries(model, cursor, limit) {
      const of = entries.filter((entry) => entry.model === model);
      const start = cursor ? Number(cursor) : 0;
      const page = of.slice(start, start + limit);
      return {
        entries: page,
        continueCursor: String(start + page.length),
        isDone: start + limit >= of.length,
      };
    },
    async write(batch) {
      writeCalls++;
      if (writeCalls === options.failWriteCall) throw new Error("connection reset");
      writes.push(batch);
      for (const write of batch) {
        const entry = entries.find((candidate) => candidate.id === write.entryId);
        for (const patch of write.patches) {
          if (entry?.locales[patch.locale])
            Object.assign(entry.locales[patch.locale] ?? {}, patch.data);
        }
      }
      return {
        results: batch.map((write) => {
          const entry = entries.find((candidate) => candidate.id === write.entryId);
          const invalid = write.patches.some((patch) => typeof patch.data.rating === "string");
          return invalid
            ? {
                entryId: write.entryId,
                status: "failed" as const,
                republished: [],
                error: "VALIDATION_FAILED: rating",
              }
            : {
                entryId: write.entryId,
                status: "updated" as const,
                republished: write.republish ? (entry?.unchanged ?? []) : [],
              };
        }),
      };
    },
    async create(batch) {
      creates.push(...batch);
      return {
        results: batch.map((_, index) => ({
          status: "created" as const,
          entryId: `new_${creates.length - batch.length + index}`,
        })),
      };
    },
  };
  return { api, runs, writes, creates, checkpoints };
}

const post = (
  id: string,
  body: string,
  extra: Partial<RemoteMigrationEntry> = {},
): RemoteMigrationEntry => ({
  id,
  model: "Post",
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  locales: { en: { title: `Post ${id}`, body, rating: null } },
  stages: ["DRAFT", "PUBLISHED"],
  unchanged: ["PUBLISHED"],
  ...extra,
});

/** Rating from the body's length: 1 to 5. */
const rateByLength = defineMigration({
  name: "rate-by-length",
  model: "Post",
  republish: true,
  transform: (entry) => ({
    rating: Math.min(5, Math.max(1, String(entry.data.body ?? "").length)),
  }),
});

const options = (overrides: Partial<RunOptions> = {}) => {
  const lines: string[] = [];
  return {
    lines,
    options: {
      name: "rate-by-length",
      checksum: "c1",
      dryRun: false,
      force: false,
      batchSize: 2,
      print: (line: string) => lines.push(line),
      ...overrides,
    },
  };
};

describe("migrations", () => {
  it("dry runs print each entry's changes and write nothing", async () => {
    const fake = fakeApi([post("p1", "abc"), post("p2", "abcdefgh"), post("p3", "a")]);
    const { lines, options: dry } = options({ dryRun: true });
    const result = await runMigration(fake.api, rateByLength, dry);
    expect(result).toEqual({
      status: "dry-run",
      counts: { seen: 3, changed: 3, created: 0, failed: 0, republished: 3 },
    });
    expect(lines.slice(0, 2)).toEqual(['~ Post p1 "Post p1" [en]', "    + rating: Empty → 3"]);
    expect(fake.writes).toEqual([]);
    expect(fake.runs).toEqual([]);
  });

  it("writes a batch per page, checkpoints it, records the run and skips it next time", async () => {
    const fake = fakeApi([post("p1", "abc"), post("p2", "abcdefgh"), post("p3", "a")]);
    const first = options();
    expect((await runMigration(fake.api, rateByLength, first.options)).counts).toEqual({
      seen: 3,
      changed: 3,
      created: 0,
      failed: 0,
      republished: 3,
    });
    expect(fake.writes.map((batch) => batch.map((write) => write.entryId))).toEqual([
      ["p1", "p2"],
      ["p3"],
    ]);
    expect(fake.writes[0]?.[0]).toEqual({
      entryId: "p1",
      patches: [{ locale: "en", data: { rating: 3 } }],
      republish: true,
    });
    expect(fake.checkpoints).toHaveLength(2);
    expect(fake.runs[0]?.status).toBe("applied");

    const again = options();
    expect((await runMigration(fake.api, rateByLength, again.options)).status).toBe("skipped");
    // Forced, it runs again, and finds nothing left to change.
    const forced = options({ force: true });
    const rerun = await runMigration(fake.api, rateByLength, forced.options);
    expect(rerun.counts).toMatchObject({ seen: 3, changed: 0 });
    expect(fake.writes).toHaveLength(2);
  });

  it("resumes an interrupted run after its last checkpoint", async () => {
    const entries = [post("p1", "abc"), post("p2", "ab"), post("p3", "a"), post("p4", "abcd")];
    const fake = fakeApi(entries, { failWriteCall: 2 });
    await expect(runMigration(fake.api, rateByLength, options().options)).rejects.toThrow(
      "connection reset",
    );
    expect(fake.runs[0]).toMatchObject({ status: "running", counts: { seen: 2, changed: 2 } });
    const resumed = options();
    const result = await runMigration(fake.api, rateByLength, resumed.options);
    expect(resumed.lines[0]).toBe("rate-by-length: resuming an interrupted run.");
    // The first page isn't visited again; the counts carry on.
    expect(fake.writes.map((batch) => batch.map((write) => write.entryId))).toEqual([
      ["p1", "p2"],
      ["p3", "p4"],
    ]);
    expect(result.counts).toMatchObject({ seen: 4, changed: 4 });
  });

  it("reports failed writes and goes on", async () => {
    const fake = fakeApi([post("p1", "abc"), post("p2", "abc")]);
    const broken = defineMigration({
      model: "Post",
      filter: (entry) => entry.id === "p2",
      transform: () => ({ rating: "five" }),
    });
    const run = options();
    const result = await runMigration(fake.api, broken, run.options);
    expect(result.counts).toMatchObject({ seen: 1, changed: 0, failed: 1 });
    expect(run.lines).toContain("! Post p2: VALIDATION_FAILED: rating");
  });

  it("scripts create entries once, even when resumed", async () => {
    const fake = fakeApi([post("p1", "abc")], { failWriteCall: 1 });
    const script = defineMigration({
      name: "authors",
      async run({ createEntry, forEachEntry }) {
        const authorId = await createEntry("Author", { name: "Ada" }, { publish: true });
        await forEachEntry("Post", () => ({ author: authorId }));
      },
    });
    await expect(
      runMigration(fake.api, script, options({ name: "authors" }).options),
    ).rejects.toThrow();
    const resumed = options({ name: "authors" });
    await runMigration(fake.api, script, resumed.options);
    expect(fake.creates).toEqual([
      { model: "Author", data: { name: "Ada" }, publish: ["PUBLISHED"] },
    ]);
    expect(fake.writes[0]?.[0]?.patches).toEqual([{ locale: "en", data: { author: "new_0" } }]);

    const dry = options({ name: "authors-dry", dryRun: true });
    await runMigration(fakeApi([post("p1", "abc")]).api, script, dry.options);
    expect(dry.lines.slice(0, 2)).toEqual([
      '+ Author "Ada" (published to PUBLISHED)',
      "    + name: Ada",
    ]);
  });
});
