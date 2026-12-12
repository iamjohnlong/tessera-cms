import { readFile, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { TRANSLATION_FORMATS, type TranslationFormat } from "@tessera-cms/core";
import { call, type Remote } from "@tessera-cms/management";
import { remoteOf } from "./transfer";

export const TRANSLATIONS_USAGE = `Translations (docs/TRANSLATION-FILES.md):
  tessera translations export --from <locale> --to <locale> --out <file>
      [--format xliff2|xliff12|csv] [--model <apiId> [--view <id>] | --entries <id,…> |
      --release <id>] [--only-missing] [--no-memory]
      Writes the entries' texts in the source locale as a translation file: localized fields,
      localized texts inside components and rich text with its formatting as inline codes.
      Exact translation memory matches are filled in unless --no-memory. The token needs
      content:read.
  tessera translations import <file> [--dry-run] [--apply-outdated] [--yes]
      Checks the file and writes its translations into the target locale's drafts; texts
      whose source changed since the export are skipped unless --apply-outdated. The token
      needs content:update.`;

interface UnitReport {
  entryId: string;
  entryTitle: string | null;
  unitId: string;
  location: string;
  status: "ready" | "unchanged" | "outdated" | "untranslated" | "invalid" | "missing";
  problem: string | null;
  written?: boolean;
}

interface ImportReport {
  sourceLocale: string;
  targetLocale: string;
  units: UnitReport[];
  counts: Record<UnitReport["status"], number>;
  written?: number;
  entries?: number;
  remembered?: number;
}

const isFormat = (value: string): value is TranslationFormat =>
  TRANSLATION_FORMATS.some((format) => format === value);

async function exportCommand(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      from: { type: "string" },
      to: { type: "string" },
      out: { type: "string" },
      format: { type: "string", default: "xliff2" },
      model: { type: "string" },
      view: { type: "string" },
      entries: { type: "string" },
      release: { type: "string" },
      "only-missing": { type: "boolean", default: false },
      "no-memory": { type: "boolean", default: false },
      url: { type: "string" },
      token: { type: "string" },
    },
  });
  if (!values.from || !values.to || !values.out) {
    console.error("Say which locales and where: --from en --to de --out ./de.xlf");
    return 1;
  }
  if (!isFormat(values.format)) {
    console.error(`--format is one of ${TRANSLATION_FORMATS.join(", ")}`);
    return 1;
  }
  const chosen = [values.model, values.entries, values.release].filter(Boolean).length;
  if (chosen !== 1) {
    console.error("Choose what to export: --model <apiId>, --entries <id,…> or --release <id>");
    return 1;
  }
  const selection = values.model
    ? { kind: "model", modelApiId: values.model, ...(values.view ? { viewId: values.view } : {}) }
    : values.entries
      ? { kind: "entries", entryIds: values.entries.split(",").map((id) => id.trim()) }
      : { kind: "release", releaseId: values.release };
  const result = await call<{
    content: string;
    entries: number;
    units: number;
    segments: number;
    prefilled: number;
    truncated: boolean;
  }>(remoteOf(values), "/management/v1/translations/export", {
    method: "POST",
    body: JSON.stringify({
      selection,
      sourceLocale: values.from,
      targetLocale: values.to,
      format: values.format,
      onlyMissing: values["only-missing"],
      useMemory: !values["no-memory"],
    }),
  });
  await writeFile(values.out, result.content);
  console.log(
    `Wrote ${values.out}: ${result.units} texts (${result.segments} segments) of ${result.entries} entries, ${result.prefilled} segments from the translation memory.`,
  );
  if (result.truncated) {
    console.log(
      "The selection has more entries than one export takes: narrow it and export the rest.",
    );
  }
  return 0;
}

/** One line per unit that needs attention, and the counts. */
function printReport(report: ImportReport, applied: boolean): void {
  for (const unit of report.units) {
    const failed = applied && unit.written === false;
    if (unit.status === "ready" && !failed) continue;
    if (unit.status === "unchanged" || unit.status === "untranslated") continue;
    const entry = unit.entryTitle ? `“${unit.entryTitle}”` : unit.entryId;
    const status = failed ? "failed" : unit.status;
    console.log(
      `  ${status.padEnd(9)} ${entry} › ${unit.location}${unit.problem ? `: ${unit.problem}` : ""}`,
    );
  }
  const { counts } = report;
  console.log(
    `${report.sourceLocale} → ${report.targetLocale}: ${counts.ready} ready, ${counts.unchanged} unchanged, ${counts.outdated} outdated, ${counts.untranslated} untranslated, ${counts.invalid} invalid, ${counts.missing} missing.`,
  );
}

async function importCommand(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      "dry-run": { type: "boolean", default: false },
      "apply-outdated": { type: "boolean", default: false },
      yes: { type: "boolean", default: false },
      url: { type: "string" },
      token: { type: "string" },
    },
  });
  const [path] = positionals;
  if (!path) {
    console.error("Name the translation file to import.");
    return 1;
  }
  const remote: Remote = remoteOf(values);
  const content = await readFile(path, "utf8");
  const preview = await call<ImportReport>(remote, "/management/v1/translations/preview", {
    method: "POST",
    body: JSON.stringify({ content }),
  });
  printReport(preview, false);
  const writable = preview.counts.ready + (values["apply-outdated"] ? preview.counts.outdated : 0);
  if (values["dry-run"] || writable === 0) return preview.counts.invalid > 0 ? 1 : 0;
  if (!values.yes && process.stdin.isTTY) {
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await prompt.question(`Write ${writable} translations? [y/N] `);
    prompt.close();
    if (!/^y(es)?$/i.test(answer.trim())) return 1;
  }
  const result = await call<ImportReport>(remote, "/management/v1/translations/import", {
    method: "POST",
    body: JSON.stringify({ content, applyOutdated: values["apply-outdated"] }),
  });
  printReport(result, true);
  console.log(
    `Wrote ${result.written ?? 0} translations into ${result.entries ?? 0} entries; ${result.remembered ?? 0} segments remembered.`,
  );
  return result.units.some((unit) => unit.written === false) ? 1 : 0;
}

/** `tessera translations export|import …`. */
export async function runTranslations(argv: string[]): Promise<number> {
  const [action, ...rest] = argv;
  if (action === "export") return await exportCommand(rest);
  if (action === "import") return await importCommand(rest);
  console.error(
    `Use "tessera translations export" or "tessera translations import".\n\n${TRANSLATIONS_USAGE}`,
  );
  return 1;
}
