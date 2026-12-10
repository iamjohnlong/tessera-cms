import { describe, expect, it } from "vitest";
import type { RichTextNode } from "./richText";
import {
  parseTranslationFile,
  type TranslationFile,
  type TranslationFormat,
  writeTranslationFile,
} from "./translationFiles";
import {
  contentHash,
  fromMemoryForm,
  type InlineToken,
  memoryForm,
  segmentValue,
  translateValue,
} from "./translationInline";

const link = { type: "link", attrs: { href: "https://example.com" } };
/** A paragraph with nested and overlapping marks, a line break, inline code and an embed. */
const doc: RichTextNode = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 2 },
      content: [{ type: "text", text: "Hello & <welcome>" }],
    },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Read " },
        { type: "text", text: "the ", marks: [{ type: "bold" }] },
        { type: "text", text: "docs", marks: [{ type: "bold" }, link] },
        { type: "text", text: " now", marks: [link] },
        { type: "hardBreak" },
        { type: "text", text: "npm i", marks: [{ type: "code" }] },
        {
          type: "inlineComponentEmbed",
          attrs: { id: "cmp_badge", component: "Badge", data: { label: "New" } },
        },
      ],
    },
    { type: "codeBlock", content: [{ type: "text", text: "const x = 1;" }] },
    { type: "paragraph", content: [] },
  ],
};

/** German for each source segment, keeping its codes. */
function german(source: InlineToken[]): InlineToken[] {
  return source.map((token) =>
    "text" in token
      ? {
          text: token.text
            .replace("Hello", "Hallo")
            .replace("welcome", "willkommen")
            .replace("Read ", "Lies ")
            .replace("the ", "die ")
            .replace("docs", "Doku")
            .replace(" now", " jetzt"),
        }
      : token,
  );
}

describe("translation segments", () => {
  it("splits rich text by block with formatting and embeds as codes", () => {
    const { segments, codes } = segmentValue("richText", doc);
    expect(segments.map((segment) => segment.id)).toEqual(["s1", "s2"]);
    expect(codes.map((code) => [code.kind, code.label])).toEqual([
      ["pc", "bold"],
      ["pc", "link"],
      ["pc", "link"],
      ["ph", "line break"],
      ["ph", "code"],
      ["ph", "embed"],
    ]);
    // Bold opened first, so the link closes with it and reopens as a new code (XLIFF 2.0
    // ids are unique per unit).
    expect(segments[1]?.source).toEqual([
      { text: "Read " },
      { open: "1" },
      { text: "the " },
      { open: "2" },
      { text: "docs" },
      { close: "2" },
      { close: "1" },
      { open: "3" },
      { text: " now" },
      { close: "3" },
      { ph: "4" },
      { ph: "5" },
      { ph: "6" },
    ]);
  });

  it("refuses translations that drop or duplicate embeds or invent codes", () => {
    const segmented = segmentValue("richText", doc);
    const [first, second] = segmented.segments;
    if (!first || !second) throw new Error("no segments");
    const withTargets = (target: InlineToken[]) =>
      translateValue(
        "richText",
        doc,
        segmented,
        new Map([
          ["s1", german(first.source)],
          ["s2", target],
        ]),
      );
    const dropped = withTargets(
      german(second.source).filter((token) => !("ph" in token && token.ph === "6")),
    );
    expect(dropped).toMatchObject({ ok: false, problem: expect.stringContaining("embed") });
    expect(withTargets([...german(second.source), { ph: "4" }])).toMatchObject({ ok: false });
    expect(withTargets([{ open: "9" }, { text: "x" }, { close: "9" }])).toMatchObject({
      ok: false,
      problem: expect.stringContaining("no inline code 9"),
    });
    expect(withTargets([{ ph: "1" }])).toMatchObject({ ok: false });
  });

  it("keys the translation memory by text and formatting, not code numbers", () => {
    const one = memoryForm([{ text: "Hi " }, { open: "7" }, { text: "you" }, { close: "7" }]);
    const two = memoryForm([{ text: "Hi " }, { open: "2" }, { text: "you" }, { close: "2" }]);
    expect(one.text).toBe(two.text);
    expect(fromMemoryForm("Hallo {1}du{/1}", two.ids)).toEqual([
      { text: "Hallo " },
      { open: "2" },
      { text: "du" },
      { close: "2" },
    ]);
    expect(fromMemoryForm("{2/}", two.ids)).toBeNull();
  });
});

describe.each<TranslationFormat>(["xliff2", "xliff12", "csv"])("%s files", (format) => {
  it("round-trip rich text and plain text into the target value", () => {
    const rich = segmentValue("richText", doc);
    const plain = segmentValue("string", 'Pricing, "plans" {and} more');
    const file: TranslationFile = {
      sourceLocale: "en",
      targetLocale: "de",
      titles: { e1: "Launch <post>" },
      units: [
        {
          entryId: "e1",
          id: "fld_body",
          hash: contentHash(doc),
          model: "Post",
          location: "Body",
          type: "richText",
          codes: rich.codes,
          segments: rich.segments.map((segment) => ({ ...segment, target: null })),
        },
        {
          entryId: "e1",
          id: "fld_blocks.cmp_1.fld_heading",
          hash: contentHash("x"),
          model: "Post",
          location: "Blocks › Hero #1 › Heading",
          type: "string",
          maxLength: 80,
          codes: [],
          segments: plain.segments.map((segment) => ({
            ...segment,
            target: [{ text: "Preise, „Pläne“ {und} mehr" }],
          })),
        },
      ],
    };
    const written = writeTranslationFile(format, file);
    const parsed = parseTranslationFile(written);
    expect(parsed).toMatchObject({ format, sourceLocale: "en", targetLocale: "de" });
    expect(parsed.units.map((unit) => [unit.entryId, unit.id, unit.hash])).toEqual(
      file.units.map((unit) => [unit.entryId, unit.id, unit.hash]),
    );
    const [body, heading] = parsed.units;
    // What a vendor does: fill each target from the source, keeping the codes.
    expect(body?.segments.map((segment) => segment.source)).toEqual(
      rich.segments.map((segment) => segment.source),
    );
    expect(body?.segments.every((segment) => segment.target === null)).toBe(true);
    expect(heading?.segments[0]?.target).toEqual([{ text: "Preise, „Pläne“ {und} mehr" }]);

    const translated = parseTranslationFile(
      writeTranslationFile(format, {
        ...file,
        units: file.units.map((unit) => ({
          ...unit,
          segments: unit.segments.map((segment) => ({
            ...segment,
            target: german(segment.source),
          })),
        })),
      }),
    );
    const targets = new Map(
      (translated.units[0]?.segments ?? []).map((segment) => [segment.id, segment.target ?? []]),
    );
    const result = translateValue("richText", doc, rich, targets);
    expect(result).toEqual({
      ok: true,
      value: {
        ...doc,
        content: [
          { ...doc.content?.[0], content: [{ type: "text", text: "Hallo & <willkommen>" }] },
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Lies " },
              { type: "text", text: "die ", marks: [{ type: "bold" }] },
              { type: "text", text: "Doku", marks: [{ type: "bold" }, link] },
              { type: "text", text: " jetzt", marks: [link] },
              ...(doc.content?.[1]?.content?.slice(4) ?? []),
            ],
          },
          doc.content?.[2],
          doc.content?.[3],
        ],
      },
    });
  });
});

describe("reading files from translation tools", () => {
  it("accepts overlapping formatting as sc/ec and refuses DTDs", () => {
    const parsed = parseTranslationFile(`<?xml version="1.0"?>
<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" version="2.1" srcLang="en" trgLang="fr">
  <file id="e1"><group id="g"><unit id="fld_title">
    <segment id="s1"><source>a</source><target>x<sc id="1"/>y<ec startRef="1"/><cp hex="263A"/></target></segment>
  </unit></group></file>
</xliff>`);
    expect(parsed.units[0]).toMatchObject({
      entryId: "e1",
      id: "fld_title",
      hash: null,
      segments: [
        {
          id: "s1",
          target: [{ text: "x" }, { open: "1" }, { text: "y" }, { close: "1" }, { text: "☺" }],
        },
      ],
    });
    expect(() =>
      parseTranslationFile('<!DOCTYPE x [<!ENTITY a "b">]><xliff version="2.0"/>'),
    ).toThrow(/document type/);
    expect(() =>
      parseTranslationFile('<xliff version="2.0" srcLang="en" trgLang="de"><file>'),
    ).toThrow(/isn't closed/);
  });
});
