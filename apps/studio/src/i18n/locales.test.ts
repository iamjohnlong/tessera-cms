import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { formatMessage, messageShape, parseMessageStrict } from "./format";
import { LANGUAGES } from "./languages";
import ar from "./locales/ar";
import de from "./locales/de";
import { en } from "./locales/en";
import es from "./locales/es";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const LOCALES: Record<string, Record<string, string>> = { ar, de, es };
const keys = Object.keys(en);
const source: Record<string, string> = en;

describe("message format", () => {
  test("fills values, plurals, numbers and selects", () => {
    expect(formatMessage("Hi {name}", "en", { name: "Ada" })).toBe("Hi Ada");
    const entries = "{count, plural, =0 {none} one {# entry} other {# entries}}";
    expect(formatMessage(entries, "en", { count: 0 })).toBe("none");
    expect(formatMessage(entries, "en", { count: 1 })).toBe("1 entry");
    expect(formatMessage(entries, "en", { count: 1200 })).toBe("1,200 entries");
    expect(formatMessage(entries, "de", { count: 1200 })).toBe("1.200 entries");
    expect(formatMessage("{n, number}", "de", { n: 1234.5 })).toBe("1.234,5");
    expect(formatMessage("{k, select, a {A} other {B}}", "en", { k: "x" })).toBe("B");
  });

  test("uses the locale's plural categories", () => {
    const files =
      "{count, plural, zero {لا ملفات} one {ملف} two {ملفان} few {# ملفات} many {# ملفًا} other {# ملف}}";
    expect(formatMessage(files, "ar", { count: 2 })).toBe("ملفان");
    expect(formatMessage(files, "ar", { count: 5 })).toBe("5 ملفات");
    expect(formatMessage(files, "ar", { count: 11 })).toBe("11 ملفًا");
  });

  test("quotes braces and drops tags in plain text", () => {
    expect(formatMessage("Use '{'slug'}' here, don't", "en")).toBe("Use {slug} here, don't");
    expect(formatMessage("''{name}''", "en", { name: "x" })).toBe("'x'");
    expect(formatMessage("A <b>bold {x}</b> word", "en", { x: 1 })).toBe("A bold 1 word");
  });
});

describe("locales", () => {
  test("every English message parses", () => {
    for (const key of keys) expect(() => parseMessageStrict(source[key] ?? ""), key).not.toThrow();
  });

  test("the test covers every shipped language", () => {
    expect(Object.keys(LOCALES).sort()).toEqual(
      Object.keys(LANGUAGES)
        .filter((code) => code !== "en")
        .sort(),
    );
  });

  for (const [code, messages] of Object.entries(LOCALES)) {
    test(`${code} has exactly the English keys`, () => {
      expect(keys.filter((key) => !(key in messages))).toEqual([]);
      expect(Object.keys(messages).filter((key) => !(key in source))).toEqual([]);
    });

    test(`${code} keeps each message's placeholders and tags`, () => {
      const wrong: string[] = [];
      for (const key of keys) {
        const translated = messages[key];
        if (translated === undefined) continue;
        try {
          const shape = JSON.stringify(messageShape(translated));
          if (shape !== JSON.stringify(messageShape(source[key] ?? ""))) wrong.push(key);
        } catch (error) {
          wrong.push(`${key}: ${String(error)}`);
        }
      }
      expect(wrong).toEqual([]);
    });
  }

  test("every key is used", () => {
    // A key counts as used when the source quotes it, or quotes a prefix of it that ends in a
    // dot (`tDynamic("error.", code, …)`). That a quoted key exists is the type checker's job.
    const quoted = new Set<string>();
    const read = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== "locales") read(path);
        } else if (/\.tsx?$/.test(entry.name) && !entry.name.includes(".test.")) {
          for (const match of readFileSync(path, "utf8").matchAll(/"([A-Za-z]+\.[^"\s]*)"/g)) {
            if (match[1]) quoted.add(match[1]);
          }
        }
      }
    };
    read(SRC);
    const prefixes = [...quoted].filter((text) => text.endsWith("."));
    const used = (key: string) => quoted.has(key) || prefixes.some((p) => key.startsWith(p));
    expect(keys.filter((key) => !used(key))).toEqual([]);
  });
});
