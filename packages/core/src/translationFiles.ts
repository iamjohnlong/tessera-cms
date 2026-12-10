import {
  fromPlaceholders,
  type InlineCode,
  type InlineToken,
  toPlaceholders,
} from "./translationInline";

/**
 * Translation files for vendors (L10N-08, docs/TRANSLATION-FILES.md): XLIFF 2.0, XLIFF 1.2 and
 * CSV, written from and read back into translation units. A unit is one text value of an entry
 * in the source locale (a localized field, or a localized text inside a component item), split
 * into segments (translationInline.ts). Each unit carries the hash of its source value, so an
 * import can tell that the source changed since the export.
 */

export const TRANSLATION_FORMATS = ["xliff2", "xliff12", "csv"] as const;
export type TranslationFormat = (typeof TRANSLATION_FORMATS)[number];

/** The namespace of Tessera's own attributes in XLIFF files. */
export const TESSERA_XLIFF_NS = "urn:tessera:translation:1";

/** One unit to write. */
export interface TranslationFileUnit {
  entryId: string;
  /** `fieldId`, or `fieldId.itemId.innerFieldId` for a text inside a component item. */
  id: string;
  /** The source value's `contentHash`. */
  hash: string;
  /** The entry's model apiId. */
  model: string;
  /** For people: "Blocks › Hero #2 › Heading". */
  location: string;
  /** The field type, and its maximum length when it has one. */
  type: string;
  maxLength?: number | undefined;
  codes: InlineCode[];
  segments: {
    id: string;
    source: InlineToken[];
    /** A translation to start from (an exact translation memory match), or none. */
    target: InlineToken[] | null;
  }[];
}

export interface TranslationFile {
  sourceLocale: string;
  targetLocale: string;
  units: TranslationFileUnit[];
  /** Per entry id, its title, as context for translators. */
  titles?: Record<string, string>;
}

/** One unit read back from a file. */
export interface ParsedUnit {
  entryId: string;
  id: string;
  /** Null when the file lost it: the unit counts as outdated. */
  hash: string | null;
  segments: { id: string; source: InlineToken[] | null; target: InlineToken[] | null }[];
}

export interface ParsedTranslationFile {
  format: TranslationFormat;
  sourceLocale: string;
  targetLocale: string;
  units: ParsedUnit[];
}

/** A file that can't be read, with why. */
export class TranslationFileError extends Error {}

// ---------------------------------------------------------------------------------------------
// XML

/** An XML element: local name, attributes as written (`tsr:hash`), children. */
export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: (string | XmlElement)[];
}

const escapeText = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (text: string) =>
  escapeText(text).replace(/"/g, "&quot;").replace(/\n/g, "&#10;").replace(/\t/g, "&#9;");

/** XML's entities, and `&nbsp;` (machine translation's HTML mode writes it). */
const ENTITIES: Record<string, string> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, name: string) => {
    if (name.startsWith("#x")) return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
    if (name.startsWith("#")) return String.fromCodePoint(Number.parseInt(name.slice(1), 10));
    return ENTITIES[name] ?? whole;
  });
}

const localName = (qualified: string) => qualified.slice(qualified.indexOf(":") + 1);

/**
 * Parses an XML document into its root element. Enough XML for translation files: elements,
 * attributes, text, character references, CDATA, comments and processing instructions. DTDs
 * are refused (no entity expansion).
 */
export function parseXml(xml: string): XmlElement {
  let at = 0;
  const fail = (message: string): never => {
    const line = xml.slice(0, at).split("\n").length;
    throw new TranslationFileError(`Invalid XML at line ${line}: ${message}`);
  };
  const root: XmlElement = { name: "#document", attrs: {}, children: [] };
  const stack: XmlElement[] = [root];
  while (at < xml.length) {
    const parent = stack[stack.length - 1] ?? root;
    if (xml[at] !== "<") {
      const end = xml.indexOf("<", at);
      const text = xml.slice(at, end < 0 ? xml.length : end);
      if (stack.length > 1) parent.children.push(decodeEntities(text));
      else if (text.trim()) fail("text outside the root element");
      at = end < 0 ? xml.length : end;
      continue;
    }
    if (xml.startsWith("<!--", at)) {
      const end = xml.indexOf("-->", at);
      if (end < 0) fail("unclosed comment");
      at = end + 3;
    } else if (xml.startsWith("<![CDATA[", at)) {
      const end = xml.indexOf("]]>", at);
      if (end < 0) fail("unclosed CDATA section");
      parent.children.push(xml.slice(at + 9, end));
      at = end + 3;
    } else if (xml.startsWith("<?", at)) {
      const end = xml.indexOf("?>", at);
      if (end < 0) fail("unclosed processing instruction");
      at = end + 2;
    } else if (xml.startsWith("<!", at)) {
      fail("document type declarations aren't supported");
    } else if (xml[at + 1] === "/") {
      const end = xml.indexOf(">", at);
      if (end < 0) fail("unclosed end tag");
      const name = localName(xml.slice(at + 2, end).trim());
      if (stack.length < 2 || parent.name !== name) fail(`unexpected </${name}>`);
      stack.pop();
      at = end + 1;
    } else {
      const tag =
        /^<([A-Za-z_][\w.:-]*)((?:\s+[A-Za-z_][\w.:-]*\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/.exec(
          xml.slice(at, at + 100_000),
        );
      if (!tag) fail("malformed start tag");
      const [whole = "", qualified = "", rawAttrs = "", selfClosing] = tag ?? [];
      const attrs: Record<string, string> = {};
      for (const match of rawAttrs.matchAll(/([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        attrs[match[1] ?? ""] = decodeEntities(match[2] ?? match[3] ?? "");
      }
      const element: XmlElement = { name: localName(qualified), attrs, children: [] };
      if (stack.length === 1 && root.children.some((child) => typeof child !== "string")) {
        fail("more than one root element");
      }
      parent.children.push(element);
      if (!selfClosing) stack.push(element);
      at += whole.length;
    }
  }
  if (stack.length > 1) fail(`<${stack[stack.length - 1]?.name}> isn't closed`);
  const element = root.children.find((child) => typeof child !== "string");
  if (!element || typeof element === "string") throw new TranslationFileError("The XML is empty");
  return element;
}

/** An attribute by local name, whatever its prefix. */
export function attrOf(element: XmlElement, name: string): string | undefined {
  if (name in element.attrs) return element.attrs[name];
  const key = Object.keys(element.attrs).find((candidate) => localName(candidate) === name);
  return key === undefined ? undefined : element.attrs[key];
}

const elementsOf = (element: XmlElement, name: string) =>
  element.children.filter(
    (child): child is XmlElement => typeof child !== "string" && child.name === name,
  );

/**
 * Inline content as tokens: XLIFF 2.0 (`pc`, `ph`, `sc`/`ec`, `mrk`, `cp`), XLIFF 1.2 (`g`,
 * `x`, `bx`/`ex`, `bpt`/`ept`, `ph`, `mrk`) and the XML sent to machine translation (`pc`, `ph`).
 */
export function tokensOfXml(children: readonly (string | XmlElement)[]): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pushText = (text: string) => {
    const last = tokens[tokens.length - 1];
    if (last && "text" in last) last.text += text;
    else if (text) tokens.push({ text });
  };
  const idOf = (element: XmlElement, ...names: string[]) => {
    for (const name of names) {
      const value = attrOf(element, name);
      if (value !== undefined) return value;
    }
    throw new TranslationFileError(`<${element.name}> has no id`);
  };
  const visit = (nodes: readonly (string | XmlElement)[]) => {
    for (const node of nodes) {
      if (typeof node === "string") {
        pushText(node);
        continue;
      }
      switch (node.name) {
        case "pc":
        case "g": {
          const id = idOf(node, "id");
          tokens.push({ open: id });
          visit(node.children);
          tokens.push({ close: id });
          break;
        }
        case "ph":
        case "x":
          tokens.push({ ph: idOf(node, "id") });
          break;
        case "sc":
        case "bx":
        case "bpt":
          tokens.push({ open: idOf(node, "id", "rid") });
          break;
        case "ec":
        case "ex":
        case "ept":
          tokens.push({ close: idOf(node, "startRef", "rid", "id") });
          break;
        case "mrk":
          visit(node.children);
          break;
        case "sm":
        case "em":
          break;
        case "cp":
          pushText(String.fromCodePoint(Number.parseInt(attrOf(node, "hex") ?? "0", 16)));
          break;
        default:
          throw new TranslationFileError(`Unknown inline element <${node.name}>`);
      }
    }
  };
  visit(children);
  return tokens;
}

/** Whether every paired code closes inside the one opened after it (so `pc` nests). */
function isWellNested(tokens: readonly InlineToken[]): boolean {
  const open: string[] = [];
  for (const token of tokens) {
    if ("open" in token) open.push(token.open);
    if ("close" in token && open.pop() !== token.close) return false;
  }
  return open.length === 0;
}

const SUB_TYPES: Record<string, string> = { bold: "xlf:b", italic: "xlf:i", underline: "xlf:u" };

/** A code's attributes for translation tools: type, sub-type and what to show. */
function codeAttrs(code: InlineCode | undefined): string {
  if (!code) return "";
  const type =
    code.label === "link"
      ? "link"
      : code.kind === "pc" || code.label === "line break"
        ? "fmt"
        : "other";
  const subType = code.label === "line break" ? "xlf:lb" : SUB_TYPES[code.label];
  return [
    ` type="${type}"`,
    subType ? ` subType="${subType}"` : "",
    code.kind === "ph"
      ? ` disp="${escapeAttr(`[${code.label}]`)}" canCopy="no" canDelete="no"`
      : "",
  ].join("");
}

/** Tokens as XLIFF 2.0 inline content (`pc`/`ph`; `sc`/`ec` when formatting overlaps). */
function xliff2Inline(tokens: readonly InlineToken[], codes: readonly InlineCode[]): string {
  const nested = isWellNested(tokens);
  const codeOf = (id: string) => codes.find((code) => code.id === id);
  return tokens
    .map((token) => {
      if ("text" in token) return escapeText(token.text);
      if ("ph" in token) {
        return `<ph id="${escapeAttr(token.ph)}" dataRef="d${escapeAttr(token.ph)}"${codeAttrs(codeOf(token.ph))}/>`;
      }
      if ("open" in token) {
        const id = escapeAttr(token.open);
        return nested
          ? `<pc id="${id}" dataRefStart="d${id}" dataRefEnd="d${id}"${codeAttrs(codeOf(token.open))}>`
          : `<sc id="${id}" dataRef="d${id}"${codeAttrs(codeOf(token.open))}/>`;
      }
      return nested ? "</pc>" : `<ec startRef="${escapeAttr(token.close)}"/>`;
    })
    .join("");
}

/** Tokens as XLIFF 1.2 inline content (`g`/`x`; `bx`/`ex` when formatting overlaps). */
function xliff12Inline(tokens: readonly InlineToken[], codes: readonly InlineCode[]): string {
  const nested = isWellNested(tokens);
  const ctypeOf = (id: string) => {
    const label = codes.find((code) => code.id === id)?.label ?? "";
    return label === "bold" || label === "italic" || label === "underline"
      ? label
      : label === "line break"
        ? "lb"
        : `x-${label.replace(/[^a-z0-9]+/gi, "-")}`;
  };
  return tokens
    .map((token) => {
      if ("text" in token) return escapeText(token.text);
      if ("ph" in token) return `<x id="${escapeAttr(token.ph)}" ctype="${ctypeOf(token.ph)}"/>`;
      if ("open" in token) {
        const id = escapeAttr(token.open);
        return nested
          ? `<g id="${id}" ctype="${ctypeOf(token.open)}">`
          : `<bx id="${id}" ctype="${ctypeOf(token.open)}"/>`;
      }
      return nested
        ? "</g>"
        : `<ex id="e${escapeAttr(token.close)}" rid="${escapeAttr(token.close)}"/>`;
    })
    .join("");
}

/**
 * Tokens as XML for machine translation (DeepL `tag_handling=xml`, Google `format=html`):
 * formatting as `<pc id>` around text, standalone codes as `<ph id/>`.
 */
export function tokensToMachineXml(tokens: readonly InlineToken[]): string {
  return tokens
    .map((token) =>
      "text" in token
        ? escapeText(token.text)
        : "open" in token
          ? `<pc id="${escapeAttr(token.open)}">`
          : "close" in token
            ? "</pc>"
            : `<ph id="${escapeAttr(token.ph)}"></ph>`,
    )
    .join("");
}

/** A machine translation's XML (`tokensToMachineXml`) as tokens. */
export function machineXmlToTokens(xml: string): InlineToken[] {
  return tokensOfXml(parseXml(`<r>${xml}</r>`).children);
}

// ---------------------------------------------------------------------------------------------
// Writers

const unitNotes = (unit: TranslationFileUnit) => [
  { category: "location", text: unit.location },
  {
    category: "format",
    text: unit.maxLength ? `${unit.type}, at most ${unit.maxLength} characters` : unit.type,
  },
  ...unit.codes.map((code) => ({
    category: "code",
    text: `${code.id}: ${code.label}${
      code.label === "link" && typeof code.data === "object" && code.data !== null
        ? ` ${JSON.stringify(Reflect.get(code.data, "attrs") ?? {})}`
        : ""
    }`,
  })),
];

/** Units grouped by entry, in their order. */
function byEntry(units: readonly TranslationFileUnit[]): [string, TranslationFileUnit[]][] {
  const groups = new Map<string, TranslationFileUnit[]>();
  for (const unit of units) groups.set(unit.entryId, [...(groups.get(unit.entryId) ?? []), unit]);
  return [...groups];
}

/** An XLIFF 2.0 document: a `<file>` per entry, a `<unit>` per text, a `<segment>` per block. */
export function writeXliff2(file: TranslationFile): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" xmlns:tsr="${TESSERA_XLIFF_NS}" version="2.0" srcLang="${escapeAttr(file.sourceLocale)}" trgLang="${escapeAttr(file.targetLocale)}">`,
  ];
  for (const [entryId, units] of byEntry(file.units)) {
    const title = file.titles?.[entryId];
    lines.push(
      `  <file id="${escapeAttr(entryId)}" original="${escapeAttr(`${units[0]?.model ?? ""}/${entryId}`)}" tsr:entry="${escapeAttr(entryId)}">`,
    );
    if (title) {
      lines.push(`    <notes><note category="title">${escapeText(title)}</note></notes>`);
    }
    for (const unit of units) {
      lines.push(
        `    <unit id="${escapeAttr(unit.id)}" name="${escapeAttr(unit.location)}" tsr:hash="${unit.hash}">`,
        "      <notes>",
        ...unitNotes(unit).map(
          (note) => `        <note category="${note.category}">${escapeText(note.text)}</note>`,
        ),
        "      </notes>",
      );
      if (unit.codes.length > 0) {
        lines.push("      <originalData>");
        for (const code of unit.codes) {
          lines.push(
            `        <data id="d${escapeAttr(code.id)}">${escapeText(JSON.stringify(code.data))}</data>`,
          );
        }
        lines.push("      </originalData>");
      }
      for (const segment of unit.segments) {
        lines.push(
          `      <segment id="${escapeAttr(segment.id)}" state="${segment.target ? "translated" : "initial"}"${segment.target ? ' subState="tsr:memory"' : ""}>`,
          `        <source xml:space="preserve">${xliff2Inline(segment.source, unit.codes)}</source>`,
          ...(segment.target
            ? [
                `        <target xml:space="preserve">${xliff2Inline(segment.target, unit.codes)}</target>`,
              ]
            : []),
          "      </segment>",
        );
      }
      lines.push("    </unit>");
    }
    lines.push("  </file>");
  }
  lines.push("</xliff>", "");
  return lines.join("\n");
}

/**
 * An XLIFF 1.2 document: a `<file>` per entry, a `<group>` per text and a `<trans-unit>` per
 * block, with ids `entryId/unitId/segmentId`.
 */
export function writeXliff12(file: TranslationFile): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<xliff xmlns="urn:oasis:names:tc:xliff:document:1.2" xmlns:tsr="${TESSERA_XLIFF_NS}" version="1.2">`,
  ];
  for (const [entryId, units] of byEntry(file.units)) {
    const title = file.titles?.[entryId];
    lines.push(
      `  <file original="${escapeAttr(`${units[0]?.model ?? ""}/${entryId}`)}" source-language="${escapeAttr(file.sourceLocale)}" target-language="${escapeAttr(file.targetLocale)}" datatype="plaintext" tsr:entry="${escapeAttr(entryId)}">`,
      ...(title ? [`    <header><note>${escapeText(title)}</note></header>`] : []),
      "    <body>",
    );
    for (const unit of units) {
      lines.push(
        `      <group id="${escapeAttr(`${entryId}/${unit.id}`)}" resname="${escapeAttr(unit.location)}" tsr:unit="${escapeAttr(unit.id)}" tsr:hash="${unit.hash}">`,
        ...unitNotes(unit).map(
          (note) => `        <note from="${note.category}">${escapeText(note.text)}</note>`,
        ),
      );
      for (const segment of unit.segments) {
        lines.push(
          `        <trans-unit id="${escapeAttr(`${entryId}/${unit.id}/${segment.id}`)}" xml:space="preserve"${unit.maxLength ? ` size-unit="char" maxwidth="${unit.maxLength}"` : ""}>`,
          `          <source>${xliff12Inline(segment.source, unit.codes)}</source>`,
          ...(segment.target
            ? [
                `          <target state="translated" state-qualifier="exact-match">${xliff12Inline(segment.target, unit.codes)}</target>`,
              ]
            : []),
          "        </trans-unit>",
        );
      }
      lines.push("      </group>");
    }
    lines.push("    </body>", "  </file>");
  }
  lines.push("</xliff>", "");
  return lines.join("\n");
}

const CSV_KEYS = ["entry_id", "unit_id", "segment_id", "source_hash"] as const;

const csvCell = (value: string) =>
  /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

/**
 * A CSV file (UTF-8 with a byte order mark, for spreadsheets): a row per segment, codes as
 * `{1}`…`{/1}` and `{2/}` placeholders. Translators fill the target column.
 */
export function writeTranslationCsv(file: TranslationFile): string {
  const header = [
    ...CSV_KEYS,
    "model",
    "entry",
    "location",
    "notes",
    `source (${file.sourceLocale})`,
    `target (${file.targetLocale})`,
  ];
  const rows = file.units.flatMap((unit) =>
    unit.segments.map((segment) => [
      unit.entryId,
      unit.id,
      segment.id,
      unit.hash,
      unit.model,
      file.titles?.[unit.entryId] ?? "",
      unit.location,
      [
        unit.maxLength ? `At most ${unit.maxLength} characters` : "",
        ...unit.codes
          .filter((code) =>
            segment.source.some((token) =>
              "open" in token ? token.open === code.id : "ph" in token && token.ph === code.id,
            ),
          )
          .map((code) =>
            code.kind === "pc"
              ? `{${code.id}}…{/${code.id}}: ${code.label}`
              : `{${code.id}/}: ${code.label}`,
          ),
        segment.target ? "Target from translation memory" : "",
      ]
        .filter(Boolean)
        .join("; "),
      toPlaceholders(segment.source),
      segment.target ? toPlaceholders(segment.target) : "",
    ]),
  );
  return `\uFEFF${[header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

/** Writes a translation file in `format`. */
export function writeTranslationFile(format: TranslationFormat, file: TranslationFile): string {
  return format === "xliff2"
    ? writeXliff2(file)
    : format === "xliff12"
      ? writeXliff12(file)
      : writeTranslationCsv(file);
}

// ---------------------------------------------------------------------------------------------
// Readers

/** Parses RFC 4180 CSV (quoted cells, doubled quotes, CRLF or LF) into rows of cells. */
export function parseCsv(text: string): string[][] {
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
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"' && cell === "") {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (quoted) throw new TranslationFileError("The CSV has an unclosed quoted cell");
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((value) => value.trim() !== ""));
}

/** Units in order of first appearance, segments appended as rows come. */
function collectUnits(
  rows: {
    entryId: string;
    unitId: string;
    hash: string | null;
    segment: ParsedUnit["segments"][number];
  }[],
): ParsedUnit[] {
  const units = new Map<string, ParsedUnit>();
  for (const row of rows) {
    const key = `${row.entryId}/${row.unitId}`;
    const unit = units.get(key) ?? {
      entryId: row.entryId,
      id: row.unitId,
      hash: row.hash,
      segments: [],
    };
    if (unit.segments.some((segment) => segment.id === row.segment.id)) {
      throw new TranslationFileError(`Segment ${row.segment.id} of ${key} appears twice`);
    }
    unit.segments.push(row.segment);
    units.set(key, unit);
  }
  return [...units.values()];
}

function readCsv(text: string): ParsedTranslationFile {
  const [header, ...rows] = parseCsv(text);
  if (!header) throw new TranslationFileError("The CSV is empty");
  const columns = header.map((name) => name.trim());
  const column = (name: string) => {
    const index = columns.indexOf(name);
    if (index < 0) throw new TranslationFileError(`The CSV has no "${name}" column`);
    return index;
  };
  const localeColumn = (side: "source" | "target") => {
    const index = columns.findIndex((name) => new RegExp(`^${side} \\((.+)\\)$`).test(name));
    if (index < 0) {
      throw new TranslationFileError(`The CSV has no "${side} (<locale>)" column`);
    }
    return { index, locale: /\((.+)\)$/.exec(columns[index] ?? "")?.[1] ?? "" };
  };
  const [entry, unit, segment, hash] = CSV_KEYS.map(column);
  const source = localeColumn("source");
  const target = localeColumn("target");
  const cell = (row: string[], index: number | undefined) => row[index ?? -1] ?? "";
  return {
    format: "csv",
    sourceLocale: source.locale,
    targetLocale: target.locale,
    units: collectUnits(
      rows.map((row) => {
        const targetText = cell(row, target.index);
        return {
          entryId: cell(row, entry).trim(),
          unitId: cell(row, unit).trim(),
          hash: cell(row, hash).trim() || null,
          segment: {
            id: cell(row, segment).trim(),
            source: fromPlaceholders(cell(row, source.index)),
            target: targetText.trim() ? fromPlaceholders(targetText) : null,
          },
        };
      }),
    ),
  };
}

const textOf = (element: XmlElement | undefined) =>
  element ? tokensOfXml(element.children) : null;

function readXliff2(root: XmlElement): ParsedTranslationFile {
  const sourceLocale = attrOf(root, "srcLang");
  const targetLocale = attrOf(root, "trgLang");
  if (!sourceLocale || !targetLocale) {
    throw new TranslationFileError("The XLIFF file needs srcLang and trgLang");
  }
  const units: ParsedUnit[] = [];
  for (const file of elementsOf(root, "file")) {
    const entryId = attrOf(file, "entry") ?? attrOf(file, "id") ?? "";
    const visit = (parent: XmlElement) => {
      for (const child of parent.children) {
        if (typeof child === "string") continue;
        if (child.name === "group") visit(child);
        if (child.name !== "unit") continue;
        units.push({
          entryId,
          id: attrOf(child, "id") ?? "",
          hash: attrOf(child, "hash") ?? null,
          segments: elementsOf(child, "segment").map((segment) => ({
            id: attrOf(segment, "id") ?? "",
            source: textOf(elementsOf(segment, "source")[0]),
            target: textOf(elementsOf(segment, "target")[0]),
          })),
        });
      }
    };
    visit(file);
  }
  return { format: "xliff2", sourceLocale, targetLocale, units };
}

function readXliff12(root: XmlElement): ParsedTranslationFile {
  const files = elementsOf(root, "file");
  const sourceLocale = files[0] && attrOf(files[0], "source-language");
  const targetLocale = files[0] && attrOf(files[0], "target-language");
  if (!sourceLocale || !targetLocale) {
    throw new TranslationFileError("The XLIFF file needs source-language and target-language");
  }
  const rows: Parameters<typeof collectUnits>[0] = [];
  for (const file of files) {
    if (attrOf(file, "target-language") !== targetLocale) {
      throw new TranslationFileError("Every <file> must have the same target-language");
    }
    const visit = (parent: XmlElement, hash: string | null) => {
      for (const child of parent.children) {
        if (typeof child === "string") continue;
        if (child.name === "body" || child.name === "group") {
          visit(child, attrOf(child, "hash") ?? hash);
          continue;
        }
        if (child.name !== "trans-unit") continue;
        const [entryId = "", ...rest] = (attrOf(child, "id") ?? "").split("/");
        const segmentId = rest.pop() ?? "";
        rows.push({
          entryId: attrOf(file, "entry") ?? entryId,
          unitId: rest.join("/"),
          hash,
          segment: {
            id: segmentId,
            source: textOf(elementsOf(child, "source")[0]),
            target: textOf(elementsOf(child, "target")[0]),
          },
        });
      }
    };
    visit(file, null);
  }
  return { format: "xliff12", sourceLocale, targetLocale, units: collectUnits(rows) };
}

/** Reads an XLIFF 2.x, XLIFF 1.2 or CSV translation file; throws TranslationFileError. */
export function parseTranslationFile(content: string): ParsedTranslationFile {
  const text = content.replace(/^\uFEFF/, "");
  if (!text.trimStart().startsWith("<")) return readCsv(text);
  const root = parseXml(text);
  if (root.name !== "xliff") throw new TranslationFileError("This isn't an XLIFF file");
  const version = attrOf(root, "version") ?? "";
  if (version.startsWith("2.")) return readXliff2(root);
  if (version === "1.2") return readXliff12(root);
  throw new TranslationFileError(
    `XLIFF ${version || "without a version"} isn't supported: use 2.0 or 1.2`,
  );
}
