import { readdir } from "node:fs/promises";
import { extname, join } from "node:path";
import type TypeScript from "typescript";
import type { Node } from "typescript";
import type { DocumentSource } from "./typegenOperations";

/** A glob (`**`, `*`, `?`, `{a,b}`) as a regex over `/`-separated paths. */
export function globRegex(glob: string): RegExp {
  let source = "";
  let braces = 0;
  const pattern = glob.replace(/^\.\//, "");
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern.charAt(index);
    if (char === "*" && pattern[index + 1] === "*") {
      index++;
      if (pattern[index + 1] === "/") {
        index++;
        source += "(?:.*/)?";
      } else source += ".*";
    } else if (char === "*") source += "[^/]*";
    else if (char === "?") source += "[^/]";
    else if (char === "{") {
      braces++;
      source += "(?:";
    } else if (char === "}" && braces > 0) {
      braces--;
      source += ")";
    } else if (char === "," && braces > 0) source += "|";
    else source += char.replace(/[.+^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${source}$`);
}

/** Folders never searched for documents. */
const SKIPPED: Record<string, true> = { node_modules: true, dist: true, ".output": true };

/**
 * The files under `root` the globs match (relative, `/`-separated, sorted); globs starting with
 * `!` exclude. Hidden folders, node_modules, dist and .output aren't searched.
 */
export async function findFiles(root: string, globs: readonly string[]): Promise<string[]> {
  const include = globs.filter((glob) => !glob.startsWith("!")).map(globRegex);
  const exclude = globs
    .filter((glob) => glob.startsWith("!"))
    .map((glob) => globRegex(glob.slice(1)));
  const found: string[] = [];
  const walk = async (folder: string) => {
    const entries = await readdir(join(root, folder), { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!entry.name.startsWith(".") && !SKIPPED[entry.name]) await walk(path);
      } else if (
        include.some((glob) => glob.test(path)) &&
        !exclude.some((glob) => glob.test(path))
      ) {
        found.push(path);
      }
    }
  };
  await walk("");
  return found.sort();
}

/** The names a GraphQL template is written with. */
const TAGS: Record<string, true> = { graphql: true, gql: true };

/**
 * The GraphQL documents in a file: a whole `.graphql`/`.gql` file, or in code every
 * `graphql(`…`)`/`gql(`…`)` call and `gql`…`` template. Text with `${…}` can't be typed: those
 * are `problems` (fragments are spread by name instead). `ts` is the TypeScript compiler, which
 * the typegen command loads only when it runs.
 */
export function extractDocuments(
  file: string,
  text: string,
  ts: typeof TypeScript,
): { sources: DocumentSource[]; problems: string[] } {
  const extension = extname(file);
  if (extension === ".graphql" || extension === ".gql") {
    return {
      sources: text.trim() ? [{ file, line: 1, column: 1, text, kind: "file" }] : [],
      problems: [],
    };
  }
  const sourceFile = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    extension === ".tsx" || extension === ".jsx" ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const sources: DocumentSource[] = [];
  const problems: string[] = [];
  const add = (literal: Node, body: string, kind: DocumentSource["kind"]) => {
    // The text starts after the opening quote or backtick.
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(
      literal.getStart(sourceFile) + 1,
    );
    sources.push({ file, line: line + 1, column: character + 1, text: body, kind });
  };
  const interpolated = (node: Node) => {
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    problems.push(
      `${file}:${line + 1}:${character + 1}: GraphQL text can't have \${…}: typegen reads it as written. Spread fragments by name (...PostFields) instead.`,
    );
  };
  const visit = (node: Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      TAGS[node.expression.text]
    ) {
      const [argument] = node.arguments;
      if (
        argument &&
        (ts.isNoSubstitutionTemplateLiteral(argument) || ts.isStringLiteral(argument))
      ) {
        add(argument, argument.text, "call");
      } else if (argument && ts.isTemplateExpression(argument)) interpolated(argument);
    } else if (
      ts.isTaggedTemplateExpression(node) &&
      ts.isIdentifier(node.tag) &&
      TAGS[node.tag.text]
    ) {
      if (ts.isNoSubstitutionTemplateLiteral(node.template)) {
        add(node.template, node.template.text, "tag");
      } else interpolated(node.template);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return { sources, problems };
}
