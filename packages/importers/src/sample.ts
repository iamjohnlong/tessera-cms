import type { SchemaMapping } from "./importer";
import { inferSchemaFromJson } from "./infer";

/**
 * Pasted samples for the Copilot (AI-01 `inferSchemaFromSample`): JSON as `inferSchemaFromJson`
 * reads it, or CSV (a header row, then one entry per row), whose cells become numbers, booleans
 * and empties before the same inference, so `42`, `true` and dates get their types. The result
 * is deterministic; the Copilot then polishes names, titles and flags before proposing it.
 */

export type SampleFormat = "json" | "csv";

/** RFC 4180 CSV: quoted cells with `""` escapes and line breaks; `,`, `;` or tab separated. */
export function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const separator = [",", ";", "\t"].reduce((best, candidate) =>
    firstLine.split(candidate).length > firstLine.split(best).length ? candidate : best,
  );
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell);
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  row.push(cell);
  if (row.some((value) => value.trim() !== "")) rows.push(row);
  return rows;
}

/** A header as a field key: `Product name` → `productName`. */
function keyOf(header: string, index: number): string {
  const words = header
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const key = words
    .map((word, position) =>
      position === 0
        ? word.toLowerCase()
        : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
    )
    .join("");
  return /^[A-Za-z]/.test(key) ? key : `column${index + 1}${key ? `_${key}` : ""}`;
}

const NUMBER = /^-?\d+(\.\d+)?$/;

/** A cell's value: a number, a boolean, or the text; empty cells are left out. */
function cellValue(cell: string): unknown {
  const value = cell.trim();
  if (NUMBER.test(value) && !/^-?0\d/.test(value)) return Number(value);
  if (/^(true|false)$/i.test(value)) return value.toLowerCase() === "true";
  return value;
}

/** CSV rows as objects keyed by their header. */
export function csvRecords(text: string): Record<string, unknown>[] {
  const [header, ...rows] = parseCsv(text);
  if (!header || rows.length === 0) throw new Error("A CSV sample needs a header row and rows");
  const keys = header.map(keyOf);
  return rows.map((row) =>
    Object.fromEntries(
      keys.flatMap((key, index) => {
        const cell = row[index];
        return cell === undefined || cell.trim() === "" ? [] : [[key, cellValue(cell)]];
      }),
    ),
  );
}

/** Whether `text` reads as JSON (an object or array) or CSV. */
export const sampleFormat = (text: string): SampleFormat =>
  /^\s*[[{]/.test(text) ? "json" : "csv";

/** Infers models from a pasted sample; `name` names the model of a list of rows. */
export function inferSchemaFromSample(
  text: string,
  options: { format?: SampleFormat | undefined; name?: string | undefined } = {},
): SchemaMapping {
  const format = options.format ?? sampleFormat(text);
  if (format === "json") {
    let sample: unknown;
    try {
      sample = JSON.parse(text);
    } catch {
      throw new Error("The JSON sample doesn't parse");
    }
    return inferSchemaFromJson(sample, options.name);
  }
  return inferSchemaFromJson(csvRecords(text), options.name);
}
