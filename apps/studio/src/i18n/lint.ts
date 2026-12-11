import ts from "typescript";

/**
 * Finds user-visible text written straight into the source instead of a message (`t("key")`,
 * `<Trans>`): JSX text, translatable attributes and props, and prose in string and template
 * literals. hardcoded.test.ts fails on any finding (docs/STUDIO-I18N.md says how to mark a
 * technical literal); the extraction codemod was built on the same scan.
 */

export interface Finding {
  kind: "run" | "attr" | "literal" | "template" | "plural";
  start: number;
  end: number;
  line: number;
  /** The text as written, for reports. */
  text: string;
  /** Evaluated when the module loads, before a language is: needs a getter or a function. */
  moduleScope: boolean;
  node: ts.Node;
  /** A `run`: the consecutive JSX children that make one message. */
  children?: ts.JsxChild[];
}

/** Names and formats that read the same in every language. */
export const SAME_IN_EVERY_LANGUAGE: Record<string, true> = {
  Tessera: true,
  "Tessera Studio": true,
  Convex: true,
  GitHub: true,
  Google: true,
  Apple: true,
  Discord: true,
  Slack: true,
  Shopify: true,
  Stripe: true,
  Algolia: true,
  Meilisearch: true,
  Typesense: true,
  Markdown: true,
  Bearer: true,
  Authorization: true,
};

/** A comment with this marker on the line, or the line before, exempts a literal. */
export const IGNORE_MARKER = "i18n-ignore";

const TRANSLATABLE_ATTRIBUTES: Record<string, true> = {
  label: true,
  title: true,
  description: true,
  alt: true,
  "aria-label": true,
  "aria-description": true,
  "aria-roledescription": true,
  "aria-valuetext": true,
  "aria-placeholder": true,
  "data-agent-confirm": true,
};

/** Props and object properties whose value is shown as text, whatever it looks like. */
const TEXT_PROPERTIES: Record<string, true> = {
  ...TRANSLATABLE_ATTRIBUTES,
  hint: true,
  help: true,
  tooltip: true,
  heading: true,
  caption: true,
  subtitle: true,
  eyebrow: true,
  emptyTitle: true,
  emptyDescription: true,
  submitLabel: true,
  confirmLabel: true,
  cancelLabel: true,
  addLabel: true,
  triggerLabel: true,
};

const TECHNICAL_ATTRIBUTE =
  /^(class|classList|style|href|to|src|srcset|d|viewBox|type|name|id|for|role|target|rel|value|defaultValue|variant|size|icon|tone|key|width|height|autocomplete|autocapitalize|inputmode|enterkeyhint|method|fill|stroke|points|transform|xmlns|accept|pattern|lang|dir|slot|as|side|align|sandbox|allow|loading|decoding|referrerpolicy|crossorigin|preload|wrap|scope|step|min|max|form|charset|content|media|spellcheck|translate|language|mode|status|kind|orientation|activationMode|collisionStrategy|position|shape|color|field|path|param|section|tab|model|locale|stage|format|unit|event|stroke-.*|fill-.*|clip-.*|data-(?!agent-confirm).*|aria-(?!label$|description$|roledescription$|valuetext$|placeholder$).*|on[A-Z].*|.*[cC]lass(es)?)$/;

const TECHNICAL_PROPERTY =
  /^(class|className|classes|style|to|href|src|url|path|id|key|type|kind|role|method|icon|variant|tone|size|color|dot|mime|accept|query|code|language|pattern|regex|font|target|rel|apiId|slug|value|field|op|operator|event|events|scope|permission|section|tab|locale|stage|status|format|unit|side|align|mode|sample|example|snippet|source|template|body|headers|variables|expression|selector|shortcut|keys|.*[cC]lass(es)?|.*Id|.*Key|.*Url|.*Path|.*[fF]ont.*)$/;

const TECHNICAL_VARIABLE =
  /(class|Class|CLASS(ES)?$|_RE$|PATTERN|REGEX|QUERY$|_URL$|^URL|PATH$|_KEY$|MIME|SELECTOR|_SCRIPT$|SNIPPET|SAMPLE|EXAMPLE|STYLE$|FONT|SVG)/;

/** Calls whose string arguments name things for the machine. */
const TECHNICAL_CALL: Record<string, true> = {
  t: true,
  tDynamic: true,
  messageSource: true,
  querySelector: true,
  querySelectorAll: true,
  closest: true,
  matches: true,
  getAttribute: true,
  setAttribute: true,
  removeAttribute: true,
  hasAttribute: true,
  toggleAttribute: true,
  addEventListener: true,
  removeEventListener: true,
  createElement: true,
  createElementNS: true,
  getItem: true,
  setItem: true,
  removeItem: true,
  log: true,
  warn: true,
  error: true,
  info: true,
  debug: true,
  startsWith: true,
  endsWith: true,
  includes: true,
  indexOf: true,
  split: true,
  replace: true,
  replaceAll: true,
  match: true,
  test: true,
  exec: true,
  createFileRoute: true,
  literal: true,
  fetch: true,
  setData: true,
  getData: true,
  postMessage: true,
  getPropertyValue: true,
  setProperty: true,
  matchMedia: true,
  execCommand: true,
  getContext: true,
  Symbol: true,
  import: true,
  define: true,
  getElementById: true,
  getElementsByClassName: true,
  invariant: true,
  assert: true,
};

const TECHNICAL_NEW =
  /^(Error|TypeError|RangeError|URL|RegExp|Worker|Blob|File|CustomEvent|Event|Headers|Request|Response|TextDecoder|Intl\..*)$/;

const CLASS_WORDS: Record<string, true> = {
  flex: true,
  grid: true,
  block: true,
  inline: true,
  hidden: true,
  relative: true,
  absolute: true,
  fixed: true,
  sticky: true,
  static: true,
  truncate: true,
  italic: true,
  underline: true,
  uppercase: true,
  lowercase: true,
  capitalize: true,
  border: true,
  rounded: true,
  shadow: true,
  transition: true,
  group: true,
  peer: true,
  contents: true,
  link: true,
  grow: true,
  shrink: true,
  isolate: true,
  invisible: true,
  container: true,
  table: true,
  prose: true,
  ring: true,
  outline: true,
  resize: true,
  filter: true,
  transform: true,
  antialiased: true,
};

const CLASS_TOKEN = /^[!-]?[a-z0-9@*[(][a-z0-9@[\]()/:._%#,*&>+=~'"!-]*$/;

function looksLikeClasses(tokens: string[]): boolean {
  let classy = 0;
  for (const token of tokens) {
    if (!CLASS_TOKEN.test(token) || /[.,!?…]$/.test(token)) return false;
    if (/[-:[\d/]/.test(token) || CLASS_WORDS[token]) classy += 1;
  }
  return classy * 2 > tokens.length;
}

/** A line of a code sample, a command or a JSON template. */
function looksLikeCode(raw: string): boolean {
  const text = raw.trim();
  return (
    /^\s{2,}\S/.test(raw) ||
    /^(const|let|import|export|query|mutation|npx|pnpm|curl|await|return)\b/.test(text) ||
    (/[({;]$/.test(text) && /[=(]/.test(text)) ||
    /\\\n/.test(raw) ||
    /^[A-Z_]{3,}=/.test(text) ||
    /\b(color-mix|(radial|linear|conic)-gradient|rgba?|hsla?|calc|var)\(/.test(text) ||
    /^\{\s*"/.test(text)
  );
}

const PLAIN_WORD = /^[("'“‘«]?\p{L}[\p{L}’'-]*[)"'”’».,!?:;…]*$/u;

/** Whether a string reads as text for a person rather than a value for the machine. */
export function isProse(raw: string): boolean {
  const text = raw.trim();
  if (!/\p{L}{2}/u.test(text)) return false;
  if (SAME_IN_EVERY_LANGUAGE[text]) return false;
  if (/^(https?:|wss?:|\/|\.\.?\/|~\/|#|data:|mailto:|@)/.test(text)) return false;
  if (looksLikeCode(raw)) return false;
  const tokens = text.split(/\s+/);
  if (tokens.length === 1) {
    return (
      /^[A-Z][a-z]+(-[a-z]+)*[’'a-z]*[…:.!?]*$/.test(text) ||
      (raw !== text && /^[a-z]+$/.test(text))
    );
  }
  if (looksLikeClasses(tokens)) return false;
  if (/^[A-Z0-9_\s]+$/.test(text)) return false;
  let words = 0;
  let numbers = 0;
  for (const token of tokens) {
    if (PLAIN_WORD.test(token)) words += 1;
    else if (/^\d+$/.test(token)) numbers += 1;
  }
  // "1 entry", and a fragment glued to its neighbours with a space ("matching ").
  return words >= 2 || (words === 1 && (numbers > 0 || /^\p{Lu}\p{Ll}/u.test(text)));
}

/** Text in a place that is always shown: anything with words, unless it is plainly a value. */
function hasLetters(raw: string): boolean {
  const text = raw.trim();
  if (!/\p{L}{2}/u.test(text) || SAME_IN_EVERY_LANGUAGE[text]) return false;
  const word = text.replace(/[:….!?]+$/, "");
  return /\s/.test(word) || !/[._:/\\=<>{}[\]]|[a-z][A-Z]|^[A-Z0-9_]+$|^[-_]/.test(word);
}

/** JSX collapses a text node's lines: each is trimmed, and they are joined by one space. */
export function jsxText(raw: string): string {
  const lines = raw.split(/\r\n|\n|\r/);
  let out = "";
  for (let i = 0; i < lines.length; i += 1) {
    let line = (lines[i] ?? "").replace(/\t/g, " ");
    if (i !== 0) line = line.replace(/^ +/, "");
    if (i !== lines.length - 1) line = line.replace(/ +$/, "");
    if (line) out += (out && i !== 0 ? " " : "") + line;
  }
  return out;
}

const CONTROL_FLOW: Record<string, true> = {
  Show: true,
  For: true,
  Switch: true,
  Match: true,
  Loading: true,
  Errored: true,
  Dynamic: true,
  Portal: true,
  Repeat: true,
  Trans: true,
};

function isStringLike(node: ts.Node): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral {
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
}

/** `count === 1 ? "entry" : "entries"`: the counted expression, and which branch is singular. */
export function pluralParts(
  node: ts.Node,
): { count: ts.Expression; one: ts.Expression; other: ts.Expression } | null {
  if (!ts.isConditionalExpression(node)) return null;
  const condition = ts.isParenthesizedExpression(node.condition)
    ? node.condition.expression
    : node.condition;
  if (!ts.isBinaryExpression(condition)) return null;
  const isOne = (side: ts.Expression) => ts.isNumericLiteral(side) && side.text === "1";
  const operator = condition.operatorToken.kind;
  const literal = (branch: ts.Expression) =>
    isStringLike(branch) || ts.isTemplateExpression(branch);
  if (!literal(node.whenTrue) || !literal(node.whenFalse)) return null;
  if (!isOne(condition.right)) return null;
  if (
    operator === ts.SyntaxKind.EqualsEqualsEqualsToken ||
    operator === ts.SyntaxKind.EqualsEqualsToken
  ) {
    return { count: condition.left, one: node.whenTrue, other: node.whenFalse };
  }
  if (
    operator === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
    operator === ts.SyntaxKind.ExclamationEqualsToken ||
    operator === ts.SyntaxKind.GreaterThanToken
  ) {
    return { count: condition.left, one: node.whenFalse, other: node.whenTrue };
  }
  return null;
}

function containsJsxOrFunction(node: ts.Node): boolean {
  let found = false;
  const walk = (child: ts.Node) => {
    if (found) return;
    if (
      ts.isJsxElement(child) ||
      ts.isJsxSelfClosingElement(child) ||
      ts.isJsxFragment(child) ||
      ts.isArrowFunction(child) ||
      ts.isFunctionExpression(child)
    ) {
      found = true;
      return;
    }
    ts.forEachChild(child, walk);
  };
  walk(node);
  return found;
}

/** An element that can sit inside a sentence: short, holding only text, values and its like. */
export function isInlineElement(node: ts.JsxChild, source: string): node is ts.JsxElement {
  if (!ts.isJsxElement(node)) return false;
  if (CONTROL_FLOW[node.openingElement.tagName.getText()]) return false;
  if (node.end - node.pos > 400) return false;
  for (const child of node.children) {
    if (ts.isJsxText(child)) continue;
    if (ts.isJsxExpression(child)) {
      if (child.expression && containsJsxOrFunction(child.expression)) return false;
      continue;
    }
    if (ts.isJsxSelfClosingElement(child)) continue;
    if (!isInlineElement(child, source)) return false;
  }
  // A wrapper around icons alone is decoration, not part of a sentence.
  return node.children.some(
    (child) =>
      (ts.isJsxText(child) && child.text.trim() !== "") ||
      (!ts.isJsxText(child) && !ts.isJsxSelfClosingElement(child)),
  );
}

type RunPiece = ts.JsxChild;

/** Elements that decorate text at its edge without being part of the sentence. */
const DECORATION =
  /^(Icon|Spinner|Avatar|Skeleton|svg|img|input|br|hr|MenuItemIcon|SelectIcon|.*Icon|.*Indicator)$/;

/** Splits an element's children into the runs that each read as one piece of text. */
function proseRuns(children: readonly ts.JsxChild[], source: string): RunPiece[][] {
  const runs: RunPiece[][] = [];
  let run: RunPiece[] = [];
  const close = () => {
    // An icon at the edge isn't part of the sentence.
    const edge = (piece: RunPiece | undefined) =>
      piece !== undefined &&
      ((ts.isJsxText(piece) && !piece.text.trim()) ||
        (ts.isJsxSelfClosingElement(piece) && DECORATION.test(piece.tagName.getText())));
    while (edge(run[0])) run.shift();
    while (edge(run[run.length - 1])) run.pop();
    const direct = run.some(
      (piece) =>
        (ts.isJsxText(piece) && /\p{L}{2}/u.test(piece.text) && hasLetters(piece.text)) ||
        (ts.isJsxExpression(piece) &&
          piece.expression !== undefined &&
          (pluralParts(piece.expression) !== null ||
            (isStringLike(piece.expression) && hasLetters(piece.expression.text)))),
    );
    if (direct) runs.push(run);
    run = [];
  };
  for (const child of children) {
    const breaks =
      (ts.isJsxExpression(child) &&
        child.expression !== undefined &&
        containsJsxOrFunction(child.expression)) ||
      ts.isJsxFragment(child) ||
      (ts.isJsxElement(child) && !isInlineElement(child, source));
    if (breaks) close();
    else run.push(child);
  }
  close();
  return runs;
}

function isFunctionLike(node: ts.Node): boolean {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isConstructorDeclaration(node)
  );
}

function atModuleScope(node: ts.Node): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (isFunctionLike(parent)) return false;
  }
  return true;
}

const COMPARISONS: Partial<Record<ts.SyntaxKind, true>> = {
  [ts.SyntaxKind.EqualsEqualsEqualsToken]: true,
  [ts.SyntaxKind.ExclamationEqualsEqualsToken]: true,
  [ts.SyntaxKind.EqualsEqualsToken]: true,
  [ts.SyntaxKind.ExclamationEqualsToken]: true,
  [ts.SyntaxKind.LessThanToken]: true,
  [ts.SyntaxKind.GreaterThanToken]: true,
  [ts.SyntaxKind.InKeyword]: true,
};

/**
 * Where a literal's value ends up: "text" (shown, whatever it looks like), "technical" (never
 * shown), or "unknown" (shown if it reads as prose).
 */
function placeOf(node: ts.Node): "text" | "technical" | "unknown" {
  let child = node;
  for (let parent = node.parent; parent; child = parent, parent = parent.parent) {
    if (
      ts.isParenthesizedExpression(parent) ||
      ts.isAsExpression(parent) ||
      ts.isSatisfiesExpression(parent) ||
      ts.isNonNullExpression(parent) ||
      ts.isTemplateSpan(parent) ||
      ts.isArrayLiteralExpression(parent)
    ) {
      continue;
    }
    if (ts.isConditionalExpression(parent)) {
      if (parent.condition === child) return "technical";
      continue;
    }
    if (ts.isBinaryExpression(parent)) {
      const operator = parent.operatorToken.kind;
      if (COMPARISONS[operator]) return "technical";
      if (
        operator === ts.SyntaxKind.QuestionQuestionToken ||
        operator === ts.SyntaxKind.BarBarToken ||
        operator === ts.SyntaxKind.AmpersandAmpersandToken ||
        operator === ts.SyntaxKind.PlusToken
      ) {
        continue;
      }
      return "unknown";
    }
    if (ts.isTemplateExpression(parent)) {
      // A value inside a larger text is text when that text is.
      continue;
    }
    if (ts.isJsxExpression(parent)) {
      const holder = parent.parent;
      if (ts.isJsxAttribute(holder)) {
        const name = holder.name.getText();
        if (TEXT_PROPERTIES[name]) return "text";
        return TECHNICAL_ATTRIBUTE.test(name) ? "technical" : "unknown";
      }
      return "text";
    }
    if (ts.isJsxAttribute(parent)) {
      const name = parent.name.getText();
      if (TEXT_PROPERTIES[name]) return "text";
      return TECHNICAL_ATTRIBUTE.test(name) ? "technical" : "unknown";
    }
    if (ts.isPropertyAssignment(parent)) {
      if (parent.name === child) return "technical";
      const name = ts.isComputedPropertyName(parent.name) ? "" : parent.name.getText();
      const bare = name.replace(/^["']|["']$/g, "");
      if (TEXT_PROPERTIES[bare] && bare !== "alt") return "text";
      return TECHNICAL_PROPERTY.test(bare) ? "technical" : "unknown";
    }
    if (ts.isCallExpression(parent)) {
      if (parent.expression === child) return "unknown";
      const callee = parent.expression;
      const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : callee.getText();
      if (TECHNICAL_CALL[name]) return "technical";
      if (ts.isPropertyAccessExpression(callee) && /classList$/.test(callee.expression.getText())) {
        return "technical";
      }
      if (name === "toast") return "text";
      return "unknown";
    }
    if (ts.isNewExpression(parent)) {
      return TECHNICAL_NEW.test(parent.expression.getText()) ? "technical" : "unknown";
    }
    if (ts.isVariableDeclaration(parent)) {
      return TECHNICAL_VARIABLE.test(parent.name.getText()) ? "technical" : "unknown";
    }
    if (
      ts.isImportDeclaration(parent) ||
      ts.isExportDeclaration(parent) ||
      ts.isExternalModuleReference(parent) ||
      ts.isLiteralTypeNode(parent) ||
      ts.isTypeNode(parent) ||
      ts.isElementAccessExpression(parent) ||
      ts.isCaseClause(parent) ||
      ts.isTaggedTemplateExpression(parent) ||
      ts.isComputedPropertyName(parent) ||
      ts.isEnumMember(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isExpressionStatement(parent)
    ) {
      return "technical";
    }
    return "unknown";
  }
  return "unknown";
}

/** Every piece of user-visible text in a source file that isn't a message. */
export function scanSource(fileName: string, source: string): Finding[] {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const lines = source.split("\n");
  const findings: Finding[] = [];
  const push = (kind: Finding["kind"], node: ts.Node, text: string, children?: ts.JsxChild[]) => {
    const first = children?.[0];
    const last = children?.[children.length - 1];
    const start = first ? first.getFullStart() : node.getStart(file);
    const end = last ? last.end : node.end;
    const line = file.getLineAndCharacterOfPosition(children ? start + 1 : start).line;
    const marked = (at: number) => lines[at]?.includes(IGNORE_MARKER) ?? false;
    if (marked(line) || marked(line - 1)) return;
    findings.push({
      kind,
      start,
      end,
      line: line + 1,
      text: text.trim().replace(/\s+/g, " ").slice(0, 120),
      moduleScope: atModuleScope(node),
      node,
      children,
    });
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      for (const run of proseRuns(node.children, source)) {
        const first = run[0];
        const last = run[run.length - 1];
        if (!first || !last) continue;
        push("run", node, source.slice(first.getFullStart(), last.end), run);
      }
    } else if (
      ts.isJsxAttribute(node) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer)
    ) {
      const name = node.name.getText();
      const text = node.initializer.text;
      const shown = TEXT_PROPERTIES[name]
        ? hasLetters(text)
        : !TECHNICAL_ATTRIBUTE.test(name) && isProse(text);
      if (shown) push("attr", node, text);
      return;
    } else if (pluralParts(node) && placeOf(node) !== "technical") {
      push("plural", node, node.getText(file));
      return;
    } else if (isStringLike(node)) {
      const place = placeOf(node);
      if (place === "text" ? hasLetters(node.text) : place === "unknown" && isProse(node.text)) {
        push("literal", node, node.text);
      }
      return;
    } else if (ts.isTemplateExpression(node)) {
      const fixed = node.head.text + node.templateSpans.map((span) => span.literal.text).join(" ");
      const place = placeOf(node);
      const plural = node.templateSpans.some((span) => pluralParts(span.expression) !== null);
      if (
        place !== "technical" &&
        (plural || (place === "text" ? hasLetters(fixed) : isProse(fixed)))
      ) {
        push("template", node, node.getText(file));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);

  // Text inside a finding belongs to it: a sentence's inline elements, a plural's branches.
  findings.sort((a, b) => a.start - b.start || b.end - a.end);
  return findings;
}

/** The findings not inside another one: what a person has to fix. */
export function outermost(findings: Finding[]): Finding[] {
  const kept: Finding[] = [];
  let end = -1;
  for (const finding of findings) {
    if (finding.start >= end) {
      kept.push(finding);
      end = finding.end;
    }
  }
  return kept;
}
