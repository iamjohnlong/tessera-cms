import { expect, test } from "vitest";
import { parseMarkdown } from "./markdown";

test("a stepwise reply becomes structure, not literal asterisks and backticks", () => {
  expect(
    parseMarkdown(
      "**1. Add the preview URL**\n- Go to **Settings → Previews**\n- Use `{slug}` and `{token}`",
    ),
  ).toEqual([
    {
      kind: "paragraph",
      children: [{ kind: "strong", children: [{ kind: "text", text: "1. Add the preview URL" }] }],
    },
    {
      kind: "list",
      ordered: false,
      start: 1,
      loose: false,
      items: [
        {
          checked: null,
          children: [
            {
              kind: "paragraph",
              children: [
                { kind: "text", text: "Go to " },
                { kind: "strong", children: [{ kind: "text", text: "Settings → Previews" }] },
              ],
            },
          ],
        },
        {
          checked: null,
          children: [
            {
              kind: "paragraph",
              children: [
                { kind: "text", text: "Use " },
                { kind: "code", text: "{slug}" },
                { kind: "text", text: " and " },
                { kind: "code", text: "{token}" },
              ],
            },
          ],
        },
      ],
    },
  ]);
});

test("HTML the model echoes from content stays visible text", () => {
  expect(parseMarkdown("Hi <img src=x onerror=alert(1)> there")).toEqual([
    {
      kind: "paragraph",
      children: [
        { kind: "text", text: "Hi " },
        { kind: "text", text: "<img src=x onerror=alert(1)>" },
        { kind: "text", text: " there" },
      ],
    },
  ]);
  expect(parseMarkdown("<script>alert(1)</script>")).toEqual([
    { kind: "paragraph", children: [{ kind: "text", text: "<script>alert(1)</script>" }] },
  ]);
});

test("only http(s) and mailto become links, and images never load", () => {
  const [paragraph] = parseMarkdown(
    "[a](javascript:alert(1)) [b](./VISUAL-EDITING.md) [c](https://tessera.dev/docs) [d](mailto:x@y.z) ![leak](https://evil.example/?d=secret)",
  );
  expect(paragraph).toEqual({
    kind: "paragraph",
    children: [
      { kind: "text", text: "a" },
      { kind: "text", text: " " },
      { kind: "text", text: "b" },
      { kind: "text", text: " " },
      { kind: "link", href: "https://tessera.dev/docs", children: [{ kind: "text", text: "c" }] },
      { kind: "text", text: " " },
      { kind: "link", href: "mailto:x@y.z", children: [{ kind: "text", text: "d" }] },
      { kind: "text", text: " " },
      {
        kind: "link",
        href: "https://evil.example/?d=secret",
        children: [{ kind: "text", text: "leak" }],
      },
    ],
  });
});

test("task lists keep their state and numbered lists their start", () => {
  expect(parseMarkdown("- [x] done\n- [ ] todo\n\n3. three\n4. four")).toMatchObject([
    { kind: "list", ordered: false, items: [{ checked: true }, { checked: false }] },
    { kind: "list", ordered: true, start: 3, items: [{ checked: null }, { checked: null }] },
  ]);
});
