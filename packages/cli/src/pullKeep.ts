import type { Node, ObjectLiteralExpression, Statement } from "typescript";

/**
 * What `tessera pull --force` keeps of the config file it replaces: the sections it doesn't write
 * (like `typegen`, `prune`, or settings the token can't read) and the file's other top-level
 * statements, as their source text.
 */
export interface KeptConfig {
  /** Top-level statements besides the config itself and its `defineConfig` import. */
  statements: string[];
  /** Properties of the config object, comments included. */
  properties: string[];
}

/**
 * The parts of `source` (a config file) that pull doesn't manage: every config property whose
 * name isn't in `managed`. Fails when the file has no `export default defineConfig({ … })` (or
 * a plain object, or a variable holding either), so nothing is dropped unseen.
 */
export async function keptConfig(
  path: string,
  source: string,
  managed: ReadonlySet<string>,
): Promise<KeptConfig> {
  // Only `pull --force` over an existing file parses one, and loading the compiler takes a
  // moment, so the module is imported here, by this command alone.
  const { default: ts } = await import("typescript");
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const textOf = (node: Node) => source.slice(node.getFullStart(), node.getEnd()).trim();

  /** The config object an expression is: `defineConfig({ … })` or `{ … }`, unwrapped. */
  const objectOf = (node: Node | undefined): ObjectLiteralExpression | undefined => {
    if (!node) return undefined;
    if (ts.isObjectLiteralExpression(node)) return node;
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node)
    ) {
      return objectOf(node.expression);
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      return node.expression.text === "defineConfig" ? objectOf(node.arguments[0]) : undefined;
    }
    return undefined;
  };

  let config: ObjectLiteralExpression | undefined;
  const replaced = new Set<Statement>();
  for (const statement of file.statements) {
    if (!ts.isExportAssignment(statement) || statement.isExportEquals) continue;
    replaced.add(statement);
    config = objectOf(statement.expression);
    if (config || !ts.isIdentifier(statement.expression)) break;
    // `export default config`: the variable's statement is replaced with it.
    const name = statement.expression.text;
    for (const candidate of file.statements) {
      if (!ts.isVariableStatement(candidate)) continue;
      const declaration = candidate.declarationList.declarations.find(
        (item) => ts.isIdentifier(item.name) && item.name.text === name,
      );
      if (declaration && candidate.declarationList.declarations.length === 1) {
        config = objectOf(declaration.initializer);
        replaced.add(candidate);
      }
    }
    break;
  }
  if (!config) {
    throw new Error(
      `${path} doesn't \`export default defineConfig({ … })\`, so pull can't tell which of its sections to keep. Move them out, or delete the file, and pull again.`,
    );
  }

  const properties = config.properties.flatMap((property) => {
    const name =
      property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
        ? property.name.text
        : undefined;
    return name !== undefined && managed.has(name) ? [] : [textOf(property)];
  });

  const statements = file.statements.flatMap((statement): string[] => {
    if (replaced.has(statement)) return [];
    // The `defineConfig` import: pull writes its own; other names from the package stay.
    if (
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === "@tessera-cms/cli"
    ) {
      const bindings = statement.importClause?.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings) || statement.importClause?.name) {
        return [textOf(statement)];
      }
      const others = bindings.elements.filter((element) => element.name.text !== "defineConfig");
      if (others.length === 0) return [];
      const kind = statement.importClause.isTypeOnly ? "import type" : "import";
      return [
        `${kind} { ${others.map((element) => element.getText(file)).join(", ")} } from "@tessera-cms/cli";`,
      ];
    }
    return [textOf(statement)];
  });
  return { statements, properties };
}
