import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { outermost, scanSource } from "./lint";

/**
 * Every user-visible string in the Studio is a message (docs/STUDIO-I18N.md). This fails on
 * text written straight into the source: use `t("area.key")` or `<Trans>`, or, for a technical
 * literal the scan mistakes for text, put `i18n-ignore` in a comment on its line or the one above.
 */

const SRC = fileURLToPath(new URL("..", import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return path === join(SRC, "i18n") ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.(gen|test)\./.test(entry.name) ? [path] : [];
  });
}

test("no user-visible text is hardcoded", () => {
  const found = sourceFiles(SRC).flatMap((path) =>
    outermost(scanSource(path, readFileSync(path, "utf8"))).map(
      (finding) => `${relative(SRC, path)}:${finding.line}  ${finding.text}`,
    ),
  );
  expect(found).toEqual([]);
  // It parses every Studio source file: about 1.5 s locally, over 5 s on a shared 2-core CI
  // runner while Turborepo runs the other packages' tests alongside.
}, 60_000);
