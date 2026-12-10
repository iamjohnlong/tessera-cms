/** What `tessera typegen` stops on: a message to print as is (paths with lines included). */
export class TypegenError extends Error {
  override name = "TypegenError";
}

/** A TSDoc comment for `text` at `indent`, or nothing when there's no text. */
export function tsDoc(text: string | undefined | null, indent = ""): string {
  const lines = (text ?? "")
    .trim()
    .replaceAll("*/", "*\\/")
    .split("\n")
    .map((line) => line.trimEnd());
  if (lines.length === 1 && lines[0] === "") return "";
  if (lines.length === 1) return `${indent}/** ${lines[0]} */\n`;
  return `${indent}/**\n${lines.map((line) => `${indent} *${line ? ` ${line}` : ""}`).join("\n")}\n${indent} */\n`;
}

/** A string literal type for `value`. */
export const literal = (value: string) => JSON.stringify(value);

/**
 * The generated file's top-level declarations, in order. Two with the same name are fine when
 * they're identical (an enumeration both the schema and the GraphQL API describe); otherwise
 * generating fails, naming both.
 */
export class Declarations {
  private readonly byName = new Map<string, { code: string; origin: string }>();
  readonly blocks: string[] = [];

  add(name: string, code: string, origin: string): void {
    const existing = this.byName.get(name);
    if (existing) {
      if (existing.code === code) return;
      throw new TypegenError(
        `Two generated types would be named ${name}: ${existing.origin} and ${origin}. Rename one of them.`,
      );
    }
    this.byName.set(name, { code, origin });
    this.blocks.push(code);
  }

  /** A section heading between declarations. */
  section(title: string): void {
    this.blocks.push(`// ${"-".repeat(3)} ${title} ${"-".repeat(Math.max(3, 92 - title.length))}`);
  }
}
