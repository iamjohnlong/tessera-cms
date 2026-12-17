// ../core/src/assets.ts
import { v } from "convex/values";
var MIME_PATTERN = /^[a-z]+\/(\*|[a-z0-9][a-z0-9.+-]*)$/;
var assetKindV = v.union(
  v.literal("image"),
  v.literal("video"),
  v.literal("audio"),
  v.literal("document"),
  v.literal("other")
);
var focalPointV = v.object({ x: v.number(), y: v.number() });

// ../core/src/colors.ts
function colorInput(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) && "hex" in value && typeof value.hex === "string" ? value.hex : value;
}

// ../core/src/inverse.ts
function inverseFieldProblems(model, field, modelsById, deletedModels = /* @__PURE__ */ new Map()) {
  const inverseOf = field.config?.inverseOf;
  if (!inverseOf) return [];
  if (field.type !== "reference") return ["Only reference fields can be the inverse of a field"];
  const here = `${model.apiId}.${field.apiId}`;
  const problems = [];
  if (model.kind === "component") {
    problems.push("A component can't have an inverse field: only entries are referenced");
  }
  const ownerModel = modelsById.get(inverseOf.modelId);
  const deleted = deletedModels.get(inverseOf.modelId);
  if (!ownerModel) {
    problems.push(
      deleted ? `"${here}" is the inverse of a field of "${deleted.apiId}", which is deleted` : `"${here}" is the inverse of a field of a model that doesn't exist`
    );
    return problems;
  }
  const owner = ownerModel.fields.find((candidate) => candidate.id === inverseOf.fieldId);
  if (!owner) {
    problems.push(
      `"${here}" is the inverse of a field that doesn't exist in "${ownerModel.apiId}"`
    );
    return problems;
  }
  const there = `${ownerModel.apiId}.${owner.apiId}`;
  if (owner.type !== "reference") {
    problems.push(`"${there}" is a ${owner.type} field; only a reference field has an inverse`);
    return problems;
  }
  if (owner.config?.inverseOf) {
    problems.push(`"${there}" is itself an inverse field; name the field that stores the links`);
  }
  if (ownerModel.kind === "component") {
    problems.push(
      `"${there}" is a field of a component; references inside components can't be two-way`
    );
  }
  if (!(owner.config?.allowedModelIds ?? []).includes(model.id)) {
    problems.push(
      `"${there}" doesn't reference "${model.apiId}", so "${here}" can't be its inverse`
    );
  }
  const allowed = field.config?.allowedModelIds ?? [];
  if (allowed.length !== 1 || allowed[0] !== ownerModel.id) {
    problems.push(`An inverse field's allowed model is the owning model ("${ownerModel.apiId}")`);
  }
  const twin = model.fields.find(
    (other) => other.id !== field.id && other.config?.inverseOf?.modelId === inverseOf.modelId && other.config.inverseOf.fieldId === inverseOf.fieldId
  );
  if (twin) problems.push(`"${there}" already has an inverse in "${model.apiId}"`);
  const flags = [
    field.required ? "required" : null,
    field.unique ? "unique" : null,
    field.localized ? "localized" : null,
    field.filterable ? "filterable" : null,
    field.searchable ? "searchable" : null,
    field.variant ? "a variant field" : null
  ].filter((flag) => flag !== null);
  if (flags.length > 0) {
    problems.push(`An inverse field stores nothing, so it can't be ${flags.join(", ")}`);
  }
  if (field.initialValue !== void 0 && field.initialValue !== null) {
    problems.push("An inverse field can't have an initial value");
  }
  if (field.validations !== void 0 || field.config?.requiredWhen !== void 0) {
    problems.push("An inverse field can't have validations or a required-when condition");
  }
  const reader = model.fields.find(
    (other) => [other.config?.showWhen, other.config?.requiredWhen].some(
      (condition) => condition?.rules.some((rule) => rule.fieldId === field.id)
    )
  );
  if (reader) {
    problems.push(`"${model.apiId}.${reader.apiId}" has a condition on this inverse field`);
  }
  return problems;
}

// ../core/src/richText.ts
var isPositiveInt = (value) => Number.isInteger(value) && Number(value) >= 1;
var cellAttrs = (attrs) => (attrs.colspan === void 0 || isPositiveInt(attrs.colspan)) && (attrs.rowspan === void 0 || isPositiveInt(attrs.rowspan)) ? null : "colspan and rowspan must be whole numbers of at least 1";
var isOptionalText = (value) => value === void 0 || value === null || typeof value === "string";
var componentAttrs = (attrs) => typeof attrs.component !== "string" || attrs.component.length === 0 ? "A component embed needs its component" : typeof attrs.data !== "object" || attrs.data === null || Array.isArray(attrs.data) ? "A component embed's data must be an object" : !isOptionalText(attrs.id) ? "A component embed's id must be text" : null;
var NODE_TYPES = {
  paragraph: null,
  heading: (attrs) => Number.isInteger(attrs.level) && Number(attrs.level) >= 1 && Number(attrs.level) <= 6 ? null : "A heading's level must be 1 to 6",
  blockquote: null,
  bulletList: null,
  orderedList: (attrs) => attrs.start === void 0 || Number.isInteger(attrs.start) && Number(attrs.start) >= 0 ? null : "A list's start must be a whole number",
  listItem: null,
  codeBlock: (attrs) => attrs.language === void 0 || attrs.language === null || typeof attrs.language === "string" ? null : "A code block's language must be text",
  horizontalRule: null,
  hardBreak: null,
  text: null,
  table: null,
  tableRow: null,
  tableHeader: cellAttrs,
  tableCell: cellAttrs,
  embed: (attrs) => typeof attrs.entryId === "string" && attrs.entryId.length > 0 ? null : "An embed needs the id of the entry it shows",
  assetEmbed: (attrs) => typeof attrs.assetId !== "string" || attrs.assetId.length === 0 ? "An asset embed needs the id of the asset it shows" : !isOptionalText(attrs.alt) || !isOptionalText(attrs.caption) ? "An asset embed's alt text and caption must be text" : null,
  componentEmbed: componentAttrs,
  inlineComponentEmbed: componentAttrs
};
var ANY_EMBED = { entries: true, assets: true, components: true };
function richTextEmbedKinds(field) {
  return {
    entries: (field.config?.allowedModelIds?.length ?? 0) > 0,
    assets: field.config?.allowAssetEmbeds === true,
    components: (field.config?.allowedComponentIds?.length ?? 0) > 0
  };
}
var COMPONENT_EMBED_TYPES = {
  componentEmbed: "block",
  inlineComponentEmbed: "inline"
};
var EMBED_KIND = {
  embed: ["entries", "can't embed entries"],
  assetEmbed: ["assets", "can't embed assets"],
  componentEmbed: ["components", "can't embed components"],
  inlineComponentEmbed: ["components", "can't embed components"]
};
var MARK_TYPES = {
  bold: null,
  italic: null,
  underline: null,
  strike: null,
  code: null,
  link: (attrs) => typeof attrs.href === "string" && isSafeLinkHref(attrs.href) ? null : "A link must go to an http(s) or mailto address, or a path starting with /, # or ?"
};
var MAX_DEPTH = 32;
function attributesOf(value) {
  if (value === void 0) return void 0;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value));
}
function parseMarks(value) {
  if (!Array.isArray(value)) return "has text with bad marks";
  const marks = [];
  for (const mark of value) {
    if (typeof mark !== "object" || mark === null || !("type" in mark) || typeof mark.type !== "string") {
      return "has a mark without a type";
    }
    const check = MARK_TYPES[mark.type];
    if (check === void 0) return `has an unsupported "${mark.type}" mark`;
    const attrs = attributesOf("attrs" in mark ? mark.attrs : void 0);
    if (attrs === null) return "has a mark with bad attributes";
    const problem = check?.(attrs ?? {});
    if (problem) return `has a problem: ${problem}`;
    marks.push({ type: mark.type, ...attrs ? { attrs } : {} });
  }
  return marks;
}
function parseNode(value, depth, allow) {
  if (depth > MAX_DEPTH) return { problem: `nests deeper than ${MAX_DEPTH} levels` };
  if (typeof value !== "object" || value === null || !("type" in value) || typeof value.type !== "string") {
    return { problem: "has a node without a type" };
  }
  const type = value.type;
  const check = NODE_TYPES[type];
  if (check === void 0) return { problem: `has an unsupported "${type}" node` };
  const embedKind = EMBED_KIND[type];
  if (embedKind && !allow[embedKind[0]]) return { problem: embedKind[1] };
  const attrs = attributesOf("attrs" in value ? value.attrs : void 0);
  if (attrs === null) return { problem: `has a "${type}" with bad attributes` };
  const attrProblem = check?.(attrs ?? {});
  if (attrProblem) return { problem: `has a problem: ${attrProblem}` };
  const node = { type, ...attrs ? { attrs } : {} };
  if (type === "text") {
    const text = "text" in value ? value.text : void 0;
    if (typeof text !== "string" || text.length === 0) return { problem: "has an empty text node" };
    node.text = text;
    if ("marks" in value && value.marks !== void 0) {
      const marks = parseMarks(value.marks);
      if (typeof marks === "string") return { problem: marks };
      node.marks = marks;
    }
  }
  if ("content" in value && value.content !== void 0) {
    if (!Array.isArray(value.content))
      return { problem: `has a "${type}" whose content isn't a list` };
    const content = [];
    for (const child of value.content) {
      const parsed = parseNode(child, depth + 1, allow);
      if ("problem" in parsed) return parsed;
      content.push(parsed.node);
    }
    node.content = content;
  }
  return { node };
}
function parseRichText(value, allow = ANY_EMBED) {
  if (typeof value !== "object" || value === null || !("type" in value) || value.type !== "doc" || !("content" in value) || !Array.isArray(value.content)) {
    return { problem: "must be a rich text document" };
  }
  const content = [];
  for (const child of value.content) {
    const parsed = parseNode(child, 1, allow);
    if ("problem" in parsed) return parsed;
    content.push(parsed.node);
  }
  return { document: { type: "doc", content } };
}
function componentItemOf(attrs) {
  const data = attrs?.data;
  if (typeof attrs?.component !== "string" || typeof data !== "object" || data === null || Array.isArray(data)) {
    return null;
  }
  return {
    ...typeof attrs.id === "string" ? { id: attrs.id } : {},
    component: attrs.component,
    data: Object.fromEntries(Object.entries(data))
  };
}
function richTextComponents(document) {
  const items = [];
  const visit = (node) => {
    const item = COMPONENT_EMBED_TYPES[node.type] ? componentItemOf(node.attrs) : null;
    if (item) items.push(item);
    for (const child of node.content ?? []) visit(child);
  };
  visit(document);
  return items;
}
function isSafeLinkHref(href) {
  const trimmed = href.trim();
  return /^(https?:|mailto:)/i.test(trimmed) || /^[/#?]/.test(trimmed);
}

// ../core/src/entryData.ts
function isComponentValue(value) {
  return typeof value === "object" && value !== null && "component" in value && typeof value.component === "string" && "data" in value && typeof value.data === "object" && value.data !== null;
}

// ../../node_modules/.pnpm/@cfworker+json-schema@4.1.8/node_modules/@cfworker/json-schema/dist/esm/deep-compare-strict.js
function deepCompareStrict(a, b) {
  const typeofa = typeof a;
  if (typeofa !== typeof b) {
    return false;
  }
  const aIsArray = Array.isArray(a);
  const bIsArray = Array.isArray(b);
  if (aIsArray !== bIsArray) {
    return false;
  }
  if (aIsArray) {
    const length = a.length;
    if (length !== b.length) {
      return false;
    }
    for (let i = 0; i < length; i++) {
      if (!deepCompareStrict(a[i], b[i])) {
        return false;
      }
    }
    return true;
  }
  if (typeofa === "object") {
    if (!a || !b) {
      return a === b;
    }
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    const length = aKeys.length;
    if (length !== bKeys.length) {
      return false;
    }
    for (const k of aKeys) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) {
        return false;
      }
      if (!deepCompareStrict(a[k], b[k])) {
        return false;
      }
    }
    return true;
  }
  return a === b;
}

// ../../node_modules/.pnpm/@cfworker+json-schema@4.1.8/node_modules/@cfworker/json-schema/dist/esm/pointer.js
function encodePointer(p) {
  return encodeURI(escapePointer(p)).replace(/#/g, "%23");
}
function escapePointer(p) {
  return p.replace(/~/g, "~0").replace(/\//g, "~1");
}

// ../../node_modules/.pnpm/@cfworker+json-schema@4.1.8/node_modules/@cfworker/json-schema/dist/esm/dereference.js
var uriFragmentCharacter = /^[A-Za-z0-9._~!$&'()*+,;=:@/?-]$/;
var uriPercentEncoding = /^%[0-9A-Fa-f]{2}$/;
var uriUnreservedCharacter = /^[A-Za-z0-9._~-]$/;
function normalizeURIFragment(fragment) {
  let normalized = "";
  for (let index = 0; index < fragment.length; ) {
    const character = fragment[index];
    const encoded = fragment.slice(index, index + 3);
    if (character === "%" && uriPercentEncoding.test(encoded)) {
      const decoded = String.fromCharCode(parseInt(encoded.slice(1), 16));
      normalized += uriUnreservedCharacter.test(decoded) ? decoded : encoded.toUpperCase();
      index += 3;
      continue;
    }
    const codePoint = String.fromCodePoint(fragment.codePointAt(index));
    normalized += uriFragmentCharacter.test(codePoint) ? codePoint : encodeURIComponent(codePoint);
    index += codePoint.length;
  }
  return normalized;
}
function resolveURI(reference, baseURI) {
  const url = new URL(reference, baseURI.href);
  url.hash = url.hash ? normalizeURIFragment(url.hash.slice(1)) : "";
  return url;
}
var schemaArrayKeyword = {
  prefixItems: true,
  items: true,
  allOf: true,
  anyOf: true,
  oneOf: true
};
var schemaMapKeyword = {
  $defs: true,
  definitions: true,
  properties: true,
  patternProperties: true,
  dependentSchemas: true
};
var ignoredKeyword = {
  id: true,
  $id: true,
  $ref: true,
  $schema: true,
  $anchor: true,
  $vocabulary: true,
  $comment: true,
  default: true,
  enum: true,
  const: true,
  required: true,
  dependentRequired: true,
  type: true,
  maximum: true,
  minimum: true,
  exclusiveMaximum: true,
  exclusiveMinimum: true,
  multipleOf: true,
  maxLength: true,
  minLength: true,
  pattern: true,
  format: true,
  maxItems: true,
  minItems: true,
  uniqueItems: true,
  maxProperties: true,
  minProperties: true
};
var initialBaseURI = typeof self !== "undefined" && self.location && self.location.origin !== "null" ? new URL(self.location.origin + self.location.pathname + location.search) : new URL("https://github.com/cfworker");
function dereference(schema, lookup = /* @__PURE__ */ Object.create(null), baseURI = initialBaseURI, basePointer = "", registerIdentifiers = true) {
  if (schema && typeof schema === "object" && !Array.isArray(schema)) {
    const id = schema.$id || schema["id"];
    if (id && registerIdentifiers) {
      const url = resolveURI(id, baseURI);
      if (url.hash.length > 1) {
        lookup[url.href] = schema;
      } else {
        url.hash = "";
        if (basePointer === "") {
          baseURI = url;
        } else {
          dereference(schema, lookup, baseURI);
          registerIdentifiers = false;
        }
      }
    }
  } else if (schema !== true && schema !== false) {
    return lookup;
  }
  const schemaURI = baseURI.href + (basePointer ? "#" + basePointer : "");
  if (lookup[schemaURI] !== void 0 && lookup[schemaURI] !== schema) {
    throw new Error(`Duplicate schema URI "${schemaURI}".`);
  }
  lookup[schemaURI] = schema;
  if (schema === true || schema === false) {
    return lookup;
  }
  if (schema.__absolute_uri__ === void 0) {
    Object.defineProperty(schema, "__absolute_uri__", {
      enumerable: false,
      value: schemaURI
    });
  }
  if (schema.$ref && schema.__absolute_ref__ === void 0) {
    const url = resolveURI(schema.$ref, baseURI);
    Object.defineProperty(schema, "__absolute_ref__", {
      enumerable: false,
      value: url.href
    });
  }
  if (schema.$recursiveRef && schema.__absolute_recursive_ref__ === void 0) {
    const url = resolveURI(schema.$recursiveRef, baseURI);
    Object.defineProperty(schema, "__absolute_recursive_ref__", {
      enumerable: false,
      value: url.href
    });
  }
  if (schema.$anchor && registerIdentifiers) {
    const url = resolveURI("#" + schema.$anchor, baseURI);
    lookup[url.href] = schema;
  }
  for (let key in schema) {
    if (ignoredKeyword[key]) {
      continue;
    }
    const keyBase = `${basePointer}/${encodePointer(key)}`;
    const subSchema = schema[key];
    if (Array.isArray(subSchema)) {
      if (schemaArrayKeyword[key]) {
        const length = subSchema.length;
        for (let i = 0; i < length; i++) {
          dereference(subSchema[i], lookup, baseURI, `${keyBase}/${i}`, registerIdentifiers);
        }
      }
    } else if (schemaMapKeyword[key]) {
      for (let subKey in subSchema) {
        dereference(subSchema[subKey], lookup, baseURI, `${keyBase}/${encodePointer(subKey)}`, registerIdentifiers);
      }
    } else {
      dereference(subSchema, lookup, baseURI, keyBase, registerIdentifiers);
    }
  }
  return lookup;
}

// ../../node_modules/.pnpm/@cfworker+json-schema@4.1.8/node_modules/@cfworker/json-schema/dist/esm/format.js
var DATE = /^(\d\d\d\d)-(\d\d)-(\d\d)$/;
var DAYS = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
var TIME = /^(\d\d):(\d\d):(\d\d)(\.\d+)?(z|([+-])(\d\d):(\d\d))?$/i;
var HOSTNAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[-0-9a-z]{0,61}[0-9a-z])?)*$/i;
var URIREF = /^(?:[a-z][a-z0-9+\-.]*:)?(?:\/\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'"()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*)?(?:\?(?:[a-z0-9\-._~!$&'"()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'"()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i;
var URITEMPLATE = /^(?:(?:[^\x00-\x20\x7f"<>%\\^`{|}]|%[0-9a-f]{2})|\{[+#./;?&=,!@|]?(?:[a-z0-9_]|%[0-9a-f]{2})+(?:\.(?:[a-z0-9_]|%[0-9a-f]{2})+)*(?::[1-9][0-9]{0,3}|\*)?(?:,(?:[a-z0-9_]|%[0-9a-f]{2})+(?:\.(?:[a-z0-9_]|%[0-9a-f]{2})+)*(?::[1-9][0-9]{0,3}|\*)?)*\})*$/i;
var URL_ = /^(?:(?:https?|ftp):\/\/)(?:\S+(?::\S*)?@)?(?:(?!10(?:\.\d{1,3}){3})(?!127(?:\.\d{1,3}){3})(?!169\.254(?:\.\d{1,3}){2})(?!192\.168(?:\.\d{1,3}){2})(?!172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2})(?:[1-9]\d?|1\d\d|2[01]\d|22[0-3])(?:\.(?:1?\d{1,2}|2[0-4]\d|25[0-5])){2}(?:\.(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-4]))|(?:(?:[a-z\u{00a1}-\u{ffff}0-9]+-?)*[a-z\u{00a1}-\u{ffff}0-9]+)(?:\.(?:[a-z\u{00a1}-\u{ffff}0-9]+-?)*[a-z\u{00a1}-\u{ffff}0-9]+)*(?:\.(?:[a-z\u{00a1}-\u{ffff}]{2,})))(?::\d{2,5})?(?:\/[^\s]*)?$/iu;
var UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
var JSON_POINTER = /^(?:\/(?:[^~/]|~0|~1)*)*$/;
var JSON_POINTER_URI_FRAGMENT = /^#(?:\/(?:[a-z0-9_\-.!$&'()*+,;:=@]|%[0-9a-f]{2}|~0|~1)*)*$/i;
var RELATIVE_JSON_POINTER = /^(?:0|[1-9][0-9]*)(?:#|(?:\/(?:[^~/]|~0|~1)*)*)$/;
var EMAIL_ADDRESS = /^("(?:[\x20-\x21\x23-\x5b\x5d-\x7e]|\\[\x20-\x7e])*"|[a-z0-9.!#$%&'*+/=?^_`{|}~-]+)@(.+)$/i;
var EMAIL = (input) => {
  const matches = input.match(EMAIL_ADDRESS);
  if (!matches)
    return false;
  const name = matches[1];
  const host = matches[2];
  if (!name || !host || name.length > 64 || host.length > 253)
    return false;
  if (name[0] !== '"' && (name[0] === "." || name.endsWith(".") || name.includes(".."))) {
    return false;
  }
  if (host.startsWith("[") && host.endsWith("]")) {
    const address = host.slice(1, -1);
    if (/^ipv6:/i.test(address))
      return IPV6.test(address.slice(5));
    return IPV4.test(address);
  }
  return HOSTNAME.test(host);
};
var IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)$/;
var IPV6 = /^((([0-9a-f]{1,4}:){7}([0-9a-f]{1,4}|:))|(([0-9a-f]{1,4}:){6}(:[0-9a-f]{1,4}|((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3})|:))|(([0-9a-f]{1,4}:){5}(((:[0-9a-f]{1,4}){1,2})|:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3})|:))|(([0-9a-f]{1,4}:){4}(((:[0-9a-f]{1,4}){1,3})|((:[0-9a-f]{1,4})?:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){3}(((:[0-9a-f]{1,4}){1,4})|((:[0-9a-f]{1,4}){0,2}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){2}(((:[0-9a-f]{1,4}){1,5})|((:[0-9a-f]{1,4}){0,3}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){1}(((:[0-9a-f]{1,4}){1,6})|((:[0-9a-f]{1,4}){0,4}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(:(((:[0-9a-f]{1,4}){1,7})|((:[0-9a-f]{1,4}){0,5}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:)))$/i;
var DURATION = (input) => /^P(?:\d+W|(?:(?:\d+Y(?:\d+M(?:\d+D)?)?|\d+M(?:\d+D)?|\d+D)(?:T(?:\d+H(?:\d+M(?:\d+S)?)?|\d+M(?:\d+S)?|\d+S))?|T(?:\d+H(?:\d+M(?:\d+S)?)?|\d+M(?:\d+S)?|\d+S)))$/.test(input);
function bind(r) {
  return r.test.bind(r);
}
var format = {
  date,
  time: time.bind(void 0, true),
  "date-time": date_time,
  duration: DURATION,
  uri,
  "uri-reference": bind(URIREF),
  "uri-template": bind(URITEMPLATE),
  url: bind(URL_),
  email: EMAIL,
  hostname: bind(HOSTNAME),
  ipv4: bind(IPV4),
  ipv6: bind(IPV6),
  regex,
  uuid: bind(UUID),
  "json-pointer": bind(JSON_POINTER),
  "json-pointer-uri-fragment": bind(JSON_POINTER_URI_FRAGMENT),
  "relative-json-pointer": bind(RELATIVE_JSON_POINTER)
};
function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}
function date(str) {
  const matches = str.match(DATE);
  if (!matches)
    return false;
  const yearPart = matches[1];
  const monthPart = matches[2];
  const dayPart = matches[3];
  if (!yearPart || !monthPart || !dayPart)
    return false;
  const year = +yearPart;
  const month = +monthPart;
  const day = +dayPart;
  const maxDay = month == 2 && isLeapYear(year) ? 29 : DAYS[month];
  return month >= 1 && month <= 12 && day >= 1 && maxDay !== void 0 && day <= maxDay;
}
function time(full, str) {
  const matches = str.match(TIME);
  if (!matches)
    return false;
  const hourPart = matches[1];
  const minutePart = matches[2];
  const secondPart = matches[3];
  if (!hourPart || !minutePart || !secondPart)
    return false;
  const hour = +hourPart;
  const minute = +minutePart;
  const second = +secondPart;
  const timeZone = matches[5];
  const offsetSign = matches[6];
  const offsetHour = +(matches[7] ?? 0);
  const offsetMinute = +(matches[8] ?? 0);
  if (hour > 23 || minute > 59 || second > 60 || offsetHour > 23 || offsetMinute > 59 || full && timeZone === void 0) {
    return false;
  }
  if (second < 60)
    return true;
  const offsetDirection = offsetSign === "+" ? 1 : offsetSign === "-" ? -1 : 0;
  const utcMinute = (hour * 60 + minute - offsetDirection * (offsetHour * 60 + offsetMinute) + 24 * 60) % (24 * 60);
  return utcMinute === 23 * 60 + 59;
}
var DATE_TIME_SEPARATOR = /t|\s/i;
function date_time(str) {
  const [datePart, timePart, extra] = str.split(DATE_TIME_SEPARATOR);
  return datePart !== void 0 && timePart !== void 0 && extra === void 0 && date(datePart) && time(true, timePart);
}
var NOT_URI_FRAGMENT = /\/|:/;
var URI_PATTERN = /^(?:[a-z][a-z0-9+\-.]*:)(?:\/\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)(?:\?(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i;
function uri(str) {
  return NOT_URI_FRAGMENT.test(str) && URI_PATTERN.test(str);
}
var Z_ANCHOR = /[^\\]\\Z/;
function regex(str) {
  if (Z_ANCHOR.test(str))
    return false;
  try {
    new RegExp(str, "u");
    return true;
  } catch (e) {
    return false;
  }
}

// ../../node_modules/.pnpm/@cfworker+json-schema@4.1.8/node_modules/@cfworker/json-schema/dist/esm/ucs2-length.js
function ucs2length(s) {
  let result = 0;
  let length = s.length;
  let index = 0;
  let charCode;
  while (index < length) {
    result++;
    charCode = s.charCodeAt(index++);
    if (charCode >= 55296 && charCode <= 56319 && index < length) {
      charCode = s.charCodeAt(index);
      if ((charCode & 64512) == 56320) {
        index++;
      }
    }
  }
  return result;
}

// ../../node_modules/.pnpm/@cfworker+json-schema@4.1.8/node_modules/@cfworker/json-schema/dist/esm/validate.js
function hasOwnProperty(instance, key) {
  return Object.prototype.hasOwnProperty.call(instance, key);
}
function decimalInteger(value) {
  const coefficientAndExponent = Math.abs(value).toString().split("e");
  const coefficient = coefficientAndExponent[0];
  const exponent = coefficientAndExponent[1] ?? "0";
  const point = coefficient.indexOf(".");
  const fractionLength = point === -1 ? 0 : coefficient.length - point - 1;
  return [
    BigInt(coefficient.replace(".", "")),
    Number(exponent) - fractionLength
  ];
}
function isMultipleOf(instance, divisor) {
  if (!Number.isFinite(instance) || !Number.isFinite(divisor) || divisor <= 0) {
    return false;
  }
  const [instanceCoefficient, instanceExponent] = decimalInteger(instance);
  const [divisorCoefficient, divisorExponent] = decimalInteger(divisor);
  const exponentDifference = instanceExponent - divisorExponent;
  if (exponentDifference >= 0) {
    return instanceCoefficient * 10n ** BigInt(exponentDifference) % divisorCoefficient === 0n;
  }
  return instanceCoefficient % (divisorCoefficient * 10n ** BigInt(-exponentDifference)) === 0n;
}
function validate(instance, schema, draft = "2019-09", lookup = dereference(schema), shortCircuit = true, recursiveAnchor = null, instanceLocation = "#", schemaLocation = "#", evaluated = /* @__PURE__ */ Object.create(null)) {
  if (schema === true) {
    return { valid: true, errors: [] };
  }
  if (schema === false) {
    return {
      valid: false,
      errors: [
        {
          instanceLocation,
          keyword: "false",
          keywordLocation: instanceLocation,
          error: "False boolean schema."
        }
      ]
    };
  }
  const rawInstanceType = typeof instance;
  let instanceType;
  switch (rawInstanceType) {
    case "boolean":
    case "number":
    case "string":
      instanceType = rawInstanceType;
      break;
    case "object":
      if (instance === null) {
        instanceType = "null";
      } else if (Array.isArray(instance)) {
        instanceType = "array";
      } else {
        instanceType = "object";
      }
      break;
    default:
      throw new Error(`Instances of "${rawInstanceType}" type are not supported.`);
  }
  const { $ref, $recursiveRef, $recursiveAnchor, type: $type, const: $const, enum: $enum, required: $required, not: $not, anyOf: $anyOf, allOf: $allOf, oneOf: $oneOf, if: $if, then: $then, else: $else, format: $format, properties: $properties, patternProperties: $patternProperties, additionalProperties: $additionalProperties, unevaluatedProperties: $unevaluatedProperties, minProperties: $minProperties, maxProperties: $maxProperties, propertyNames: $propertyNames, dependentRequired: $dependentRequired, dependentSchemas: $dependentSchemas, dependencies: $dependencies, prefixItems: $prefixItems, items: $items, additionalItems: $additionalItems, unevaluatedItems: $unevaluatedItems, contains: $contains, minContains: $minContains, maxContains: $maxContains, minItems: $minItems, maxItems: $maxItems, uniqueItems: $uniqueItems, minimum: $minimum, maximum: $maximum, exclusiveMinimum: $exclusiveMinimum, exclusiveMaximum: $exclusiveMaximum, multipleOf: $multipleOf, minLength: $minLength, maxLength: $maxLength, pattern: $pattern, __absolute_ref__, __absolute_recursive_ref__ } = schema;
  const errors = [];
  if ($recursiveAnchor === true && recursiveAnchor === null) {
    recursiveAnchor = schema;
  }
  if ($recursiveRef === "#") {
    const refSchema = recursiveAnchor === null ? lookup[__absolute_recursive_ref__] : recursiveAnchor;
    const keywordLocation = `${schemaLocation}/$recursiveRef`;
    const result = validate(instance, recursiveAnchor === null ? schema : recursiveAnchor, draft, lookup, shortCircuit, refSchema, instanceLocation, keywordLocation, evaluated);
    if (!result.valid) {
      errors.push({
        instanceLocation,
        keyword: "$recursiveRef",
        keywordLocation,
        error: "A subschema had errors."
      }, ...result.errors);
    }
  }
  if ($ref !== void 0) {
    const uri2 = __absolute_ref__ || $ref;
    const refSchema = lookup[uri2];
    if (refSchema === void 0) {
      let message = `Unresolved $ref "${$ref}".`;
      if (__absolute_ref__ && __absolute_ref__ !== $ref) {
        message += `  Absolute URI "${__absolute_ref__}".`;
      }
      message += `
Known schemas:
- ${Object.keys(lookup).join("\n- ")}`;
      throw new Error(message);
    }
    const keywordLocation = `${schemaLocation}/$ref`;
    const result = validate(instance, refSchema, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, keywordLocation, evaluated);
    if (!result.valid) {
      errors.push({
        instanceLocation,
        keyword: "$ref",
        keywordLocation,
        error: "A subschema had errors."
      }, ...result.errors);
    }
    if (draft === "4" || draft === "7") {
      return { valid: errors.length === 0, errors };
    }
  }
  if (Array.isArray($type)) {
    let length = $type.length;
    let valid = false;
    for (let i = 0; i < length; i++) {
      if (instanceType === $type[i] || $type[i] === "integer" && instanceType === "number" && instance % 1 === 0 && instance === instance) {
        valid = true;
        break;
      }
    }
    if (!valid) {
      errors.push({
        instanceLocation,
        keyword: "type",
        keywordLocation: `${schemaLocation}/type`,
        error: `Instance type "${instanceType}" is invalid. Expected "${$type.join('", "')}".`
      });
    }
  } else if ($type === "integer") {
    if (instanceType !== "number" || instance % 1 || instance !== instance) {
      errors.push({
        instanceLocation,
        keyword: "type",
        keywordLocation: `${schemaLocation}/type`,
        error: `Instance type "${instanceType}" is invalid. Expected "${$type}".`
      });
    }
  } else if ($type !== void 0 && instanceType !== $type) {
    errors.push({
      instanceLocation,
      keyword: "type",
      keywordLocation: `${schemaLocation}/type`,
      error: `Instance type "${instanceType}" is invalid. Expected "${$type}".`
    });
  }
  if ($const !== void 0) {
    if (instanceType === "object" || instanceType === "array") {
      if (!deepCompareStrict(instance, $const)) {
        errors.push({
          instanceLocation,
          keyword: "const",
          keywordLocation: `${schemaLocation}/const`,
          error: `Instance does not match ${JSON.stringify($const)}.`
        });
      }
    } else if (instance !== $const) {
      errors.push({
        instanceLocation,
        keyword: "const",
        keywordLocation: `${schemaLocation}/const`,
        error: `Instance does not match ${JSON.stringify($const)}.`
      });
    }
  }
  if ($enum !== void 0) {
    if (instanceType === "object" || instanceType === "array") {
      if (!$enum.some((value) => deepCompareStrict(instance, value))) {
        errors.push({
          instanceLocation,
          keyword: "enum",
          keywordLocation: `${schemaLocation}/enum`,
          error: `Instance does not match any of ${JSON.stringify($enum)}.`
        });
      }
    } else if (!$enum.some((value) => instance === value)) {
      errors.push({
        instanceLocation,
        keyword: "enum",
        keywordLocation: `${schemaLocation}/enum`,
        error: `Instance does not match any of ${JSON.stringify($enum)}.`
      });
    }
  }
  if ($not !== void 0) {
    const keywordLocation = `${schemaLocation}/not`;
    const result = validate(instance, $not, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, keywordLocation);
    if (result.valid) {
      errors.push({
        instanceLocation,
        keyword: "not",
        keywordLocation,
        error: 'Instance matched "not" schema.'
      });
    }
  }
  let subEvaluateds = [];
  if ($anyOf !== void 0) {
    const keywordLocation = `${schemaLocation}/anyOf`;
    const errorsLength = errors.length;
    let anyValid = false;
    for (const [i, subSchema] of $anyOf.entries()) {
      const subEvaluated = Object.create(evaluated);
      const result = validate(instance, subSchema, draft, lookup, shortCircuit, $recursiveAnchor === true ? recursiveAnchor : null, instanceLocation, `${keywordLocation}/${i}`, subEvaluated);
      errors.push(...result.errors);
      anyValid = anyValid || result.valid;
      if (result.valid) {
        subEvaluateds.push(subEvaluated);
      }
    }
    if (anyValid) {
      errors.length = errorsLength;
    } else {
      errors.splice(errorsLength, 0, {
        instanceLocation,
        keyword: "anyOf",
        keywordLocation,
        error: "Instance does not match any subschemas."
      });
    }
  }
  if ($allOf !== void 0) {
    const keywordLocation = `${schemaLocation}/allOf`;
    const errorsLength = errors.length;
    let allValid = true;
    for (const [i, subSchema] of $allOf.entries()) {
      const subEvaluated = Object.create(evaluated);
      const result = validate(instance, subSchema, draft, lookup, shortCircuit, $recursiveAnchor === true ? recursiveAnchor : null, instanceLocation, `${keywordLocation}/${i}`, subEvaluated);
      errors.push(...result.errors);
      allValid = allValid && result.valid;
      if (result.valid) {
        subEvaluateds.push(subEvaluated);
      }
    }
    if (allValid) {
      errors.length = errorsLength;
    } else {
      errors.splice(errorsLength, 0, {
        instanceLocation,
        keyword: "allOf",
        keywordLocation,
        error: `Instance does not match every subschema.`
      });
    }
  }
  if ($oneOf !== void 0) {
    const keywordLocation = `${schemaLocation}/oneOf`;
    const errorsLength = errors.length;
    const matches = $oneOf.filter((subSchema, i) => {
      const subEvaluated = Object.create(evaluated);
      const result = validate(instance, subSchema, draft, lookup, shortCircuit, $recursiveAnchor === true ? recursiveAnchor : null, instanceLocation, `${keywordLocation}/${i}`, subEvaluated);
      errors.push(...result.errors);
      if (result.valid) {
        subEvaluateds.push(subEvaluated);
      }
      return result.valid;
    }).length;
    if (matches === 1) {
      errors.length = errorsLength;
    } else {
      errors.splice(errorsLength, 0, {
        instanceLocation,
        keyword: "oneOf",
        keywordLocation,
        error: `Instance does not match exactly one subschema (${matches} matches).`
      });
    }
  }
  if (instanceType === "object" || instanceType === "array") {
    Object.assign(evaluated, ...subEvaluateds);
  }
  if ($if !== void 0) {
    const keywordLocation = `${schemaLocation}/if`;
    const ifEvaluated = /* @__PURE__ */ Object.create(null);
    const conditionResult = validate(instance, $if, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, keywordLocation, ifEvaluated).valid;
    if (conditionResult) {
      Object.assign(evaluated, ifEvaluated);
      if ($then !== void 0) {
        const thenResult = validate(instance, $then, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, `${schemaLocation}/then`, evaluated);
        if (!thenResult.valid) {
          errors.push({
            instanceLocation,
            keyword: "if",
            keywordLocation,
            error: `Instance does not match "then" schema.`
          }, ...thenResult.errors);
        }
      }
    } else if ($else !== void 0) {
      const elseResult = validate(instance, $else, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, `${schemaLocation}/else`, evaluated);
      if (!elseResult.valid) {
        errors.push({
          instanceLocation,
          keyword: "if",
          keywordLocation,
          error: `Instance does not match "else" schema.`
        }, ...elseResult.errors);
      }
    }
  }
  if (instanceType === "object") {
    if ($required !== void 0) {
      for (const key of $required) {
        if (!hasOwnProperty(instance, key)) {
          errors.push({
            instanceLocation,
            keyword: "required",
            keywordLocation: `${schemaLocation}/required`,
            error: `Instance does not have required property "${key}".`
          });
        }
      }
    }
    const keys = Object.keys(instance);
    if ($minProperties !== void 0 && keys.length < $minProperties) {
      errors.push({
        instanceLocation,
        keyword: "minProperties",
        keywordLocation: `${schemaLocation}/minProperties`,
        error: `Instance does not have at least ${$minProperties} properties.`
      });
    }
    if ($maxProperties !== void 0 && keys.length > $maxProperties) {
      errors.push({
        instanceLocation,
        keyword: "maxProperties",
        keywordLocation: `${schemaLocation}/maxProperties`,
        error: `Instance does not have at least ${$maxProperties} properties.`
      });
    }
    if ($propertyNames !== void 0) {
      const keywordLocation = `${schemaLocation}/propertyNames`;
      for (const key in instance) {
        const subInstancePointer = `${instanceLocation}/${encodePointer(key)}`;
        const result = validate(key, $propertyNames, draft, lookup, shortCircuit, recursiveAnchor, subInstancePointer, keywordLocation);
        if (!result.valid) {
          errors.push({
            instanceLocation,
            keyword: "propertyNames",
            keywordLocation,
            error: `Property name "${key}" does not match schema.`
          }, ...result.errors);
        }
      }
    }
    if ($dependentRequired !== void 0) {
      const keywordLocation = `${schemaLocation}/dependantRequired`;
      for (const key in $dependentRequired) {
        if (hasOwnProperty(instance, key)) {
          const required = $dependentRequired[key];
          for (const dependantKey of required) {
            if (!hasOwnProperty(instance, dependantKey)) {
              errors.push({
                instanceLocation,
                keyword: "dependentRequired",
                keywordLocation,
                error: `Instance has "${key}" but does not have "${dependantKey}".`
              });
            }
          }
        }
      }
    }
    if ($dependentSchemas !== void 0) {
      for (const [key, dependentSchema] of Object.entries($dependentSchemas)) {
        const keywordLocation = `${schemaLocation}/dependentSchemas`;
        if (hasOwnProperty(instance, key)) {
          const result = validate(instance, dependentSchema, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, `${keywordLocation}/${encodePointer(key)}`, evaluated);
          if (!result.valid) {
            errors.push({
              instanceLocation,
              keyword: "dependentSchemas",
              keywordLocation,
              error: `Instance has "${key}" but does not match dependant schema.`
            }, ...result.errors);
          }
        }
      }
    }
    if ($dependencies !== void 0) {
      const keywordLocation = `${schemaLocation}/dependencies`;
      for (const key in $dependencies) {
        if (hasOwnProperty(instance, key)) {
          const propsOrSchema = $dependencies[key];
          if (Array.isArray(propsOrSchema)) {
            for (const dependantKey of propsOrSchema) {
              if (!hasOwnProperty(instance, dependantKey)) {
                errors.push({
                  instanceLocation,
                  keyword: "dependencies",
                  keywordLocation,
                  error: `Instance has "${key}" but does not have "${dependantKey}".`
                });
              }
            }
          } else {
            const result = validate(instance, propsOrSchema, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, `${keywordLocation}/${encodePointer(key)}`);
            if (!result.valid) {
              errors.push({
                instanceLocation,
                keyword: "dependencies",
                keywordLocation,
                error: `Instance has "${key}" but does not match dependant schema.`
              }, ...result.errors);
            }
          }
        }
      }
    }
    const thisEvaluated = /* @__PURE__ */ Object.create(null);
    let stop = false;
    if ($properties !== void 0) {
      const keywordLocation = `${schemaLocation}/properties`;
      for (const [key, propertySchema] of Object.entries($properties)) {
        if (!hasOwnProperty(instance, key)) {
          continue;
        }
        const subInstancePointer = `${instanceLocation}/${encodePointer(key)}`;
        const result = validate(instance[key], propertySchema, draft, lookup, shortCircuit, recursiveAnchor, subInstancePointer, `${keywordLocation}/${encodePointer(key)}`);
        thisEvaluated[key] = true;
        if (result.valid) {
          evaluated[key] = true;
        } else {
          stop = shortCircuit;
          errors.push({
            instanceLocation,
            keyword: "properties",
            keywordLocation,
            error: `Property "${key}" does not match schema.`
          }, ...result.errors);
          if (stop)
            break;
        }
      }
    }
    if (!stop && $patternProperties !== void 0) {
      const keywordLocation = `${schemaLocation}/patternProperties`;
      for (const [pattern, subSchema] of Object.entries($patternProperties)) {
        const regex2 = new RegExp(pattern, "u");
        for (const key in instance) {
          if (!regex2.test(key)) {
            continue;
          }
          const subInstancePointer = `${instanceLocation}/${encodePointer(key)}`;
          const result = validate(instance[key], subSchema, draft, lookup, shortCircuit, recursiveAnchor, subInstancePointer, `${keywordLocation}/${encodePointer(pattern)}`);
          thisEvaluated[key] = true;
          if (result.valid) {
            evaluated[key] = true;
          } else {
            stop = shortCircuit;
            errors.push({
              instanceLocation,
              keyword: "patternProperties",
              keywordLocation,
              error: `Property "${key}" matches pattern "${pattern}" but does not match associated schema.`
            }, ...result.errors);
          }
        }
      }
    }
    if (!stop && $additionalProperties !== void 0) {
      const keywordLocation = `${schemaLocation}/additionalProperties`;
      for (const key in instance) {
        if (thisEvaluated[key]) {
          continue;
        }
        const subInstancePointer = `${instanceLocation}/${encodePointer(key)}`;
        const result = validate(instance[key], $additionalProperties, draft, lookup, shortCircuit, recursiveAnchor, subInstancePointer, keywordLocation);
        if (result.valid) {
          evaluated[key] = true;
        } else {
          stop = shortCircuit;
          errors.push({
            instanceLocation,
            keyword: "additionalProperties",
            keywordLocation,
            error: `Property "${key}" does not match additional properties schema.`
          }, ...result.errors);
        }
      }
    } else if (!stop && $unevaluatedProperties !== void 0) {
      const keywordLocation = `${schemaLocation}/unevaluatedProperties`;
      for (const key in instance) {
        if (!evaluated[key]) {
          const subInstancePointer = `${instanceLocation}/${encodePointer(key)}`;
          const result = validate(instance[key], $unevaluatedProperties, draft, lookup, shortCircuit, recursiveAnchor, subInstancePointer, keywordLocation);
          if (result.valid) {
            evaluated[key] = true;
          } else {
            errors.push({
              instanceLocation,
              keyword: "unevaluatedProperties",
              keywordLocation,
              error: `Property "${key}" does not match unevaluated properties schema.`
            }, ...result.errors);
          }
        }
      }
    }
  } else if (instanceType === "array") {
    if ($maxItems !== void 0 && instance.length > $maxItems) {
      errors.push({
        instanceLocation,
        keyword: "maxItems",
        keywordLocation: `${schemaLocation}/maxItems`,
        error: `Array has too many items (${instance.length} > ${$maxItems}).`
      });
    }
    if ($minItems !== void 0 && instance.length < $minItems) {
      errors.push({
        instanceLocation,
        keyword: "minItems",
        keywordLocation: `${schemaLocation}/minItems`,
        error: `Array has too few items (${instance.length} < ${$minItems}).`
      });
    }
    const length = instance.length;
    let i = 0;
    let stop = false;
    if ($prefixItems !== void 0) {
      const keywordLocation = `${schemaLocation}/prefixItems`;
      const length2 = Math.min($prefixItems.length, length);
      for (; i < length2; i++) {
        const result = validate(instance[i], $prefixItems[i], draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${i}`, `${keywordLocation}/${i}`);
        evaluated[i] = true;
        if (!result.valid) {
          stop = shortCircuit;
          errors.push({
            instanceLocation,
            keyword: "prefixItems",
            keywordLocation,
            error: `Items did not match schema.`
          }, ...result.errors);
          if (stop)
            break;
        }
      }
    }
    if ($items !== void 0) {
      const keywordLocation = `${schemaLocation}/items`;
      if (Array.isArray($items)) {
        const length2 = Math.min($items.length, length);
        for (; i < length2; i++) {
          const result = validate(instance[i], $items[i], draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${i}`, `${keywordLocation}/${i}`);
          evaluated[i] = true;
          if (!result.valid) {
            stop = shortCircuit;
            errors.push({
              instanceLocation,
              keyword: "items",
              keywordLocation,
              error: `Items did not match schema.`
            }, ...result.errors);
            if (stop)
              break;
          }
        }
      } else {
        for (; i < length; i++) {
          const result = validate(instance[i], $items, draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${i}`, keywordLocation);
          evaluated[i] = true;
          if (!result.valid) {
            stop = shortCircuit;
            errors.push({
              instanceLocation,
              keyword: "items",
              keywordLocation,
              error: `Items did not match schema.`
            }, ...result.errors);
            if (stop)
              break;
          }
        }
      }
      if (!stop && $additionalItems !== void 0) {
        const keywordLocation2 = `${schemaLocation}/additionalItems`;
        for (; i < length; i++) {
          const result = validate(instance[i], $additionalItems, draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${i}`, keywordLocation2);
          evaluated[i] = true;
          if (!result.valid) {
            stop = shortCircuit;
            errors.push({
              instanceLocation,
              keyword: "additionalItems",
              keywordLocation: keywordLocation2,
              error: `Items did not match additional items schema.`
            }, ...result.errors);
          }
        }
      }
    }
    if ($contains !== void 0) {
      if (length === 0 && $minContains === void 0) {
        errors.push({
          instanceLocation,
          keyword: "contains",
          keywordLocation: `${schemaLocation}/contains`,
          error: `Array is empty. It must contain at least one item matching the schema.`
        });
      } else if ($minContains !== void 0 && length < $minContains) {
        errors.push({
          instanceLocation,
          keyword: "minContains",
          keywordLocation: `${schemaLocation}/minContains`,
          error: `Array has less items (${length}) than minContains (${$minContains}).`
        });
      } else {
        const keywordLocation = `${schemaLocation}/contains`;
        const errorsLength = errors.length;
        let contained = 0;
        for (let j = 0; j < length; j++) {
          const result = validate(instance[j], $contains, draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${j}`, keywordLocation);
          if (result.valid) {
            evaluated[j] = true;
            contained++;
          } else {
            errors.push(...result.errors);
          }
        }
        if (contained >= ($minContains || 0)) {
          errors.length = errorsLength;
        }
        if ($minContains === void 0 && contained === 0) {
          errors.splice(errorsLength, 0, {
            instanceLocation,
            keyword: "contains",
            keywordLocation,
            error: `Array does not contain item matching schema.`
          });
        } else if ($minContains !== void 0 && contained < $minContains) {
          errors.push({
            instanceLocation,
            keyword: "minContains",
            keywordLocation: `${schemaLocation}/minContains`,
            error: `Array must contain at least ${$minContains} items matching schema. Only ${contained} items were found.`
          });
        } else if ($maxContains !== void 0 && contained > $maxContains) {
          errors.push({
            instanceLocation,
            keyword: "maxContains",
            keywordLocation: `${schemaLocation}/maxContains`,
            error: `Array may contain at most ${$maxContains} items matching schema. ${contained} items were found.`
          });
        }
      }
    }
    if (!stop && $unevaluatedItems !== void 0) {
      const keywordLocation = `${schemaLocation}/unevaluatedItems`;
      for (i; i < length; i++) {
        if (evaluated[i]) {
          continue;
        }
        const result = validate(instance[i], $unevaluatedItems, draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${i}`, keywordLocation);
        evaluated[i] = true;
        if (!result.valid) {
          errors.push({
            instanceLocation,
            keyword: "unevaluatedItems",
            keywordLocation,
            error: `Items did not match unevaluated items schema.`
          }, ...result.errors);
        }
      }
    }
    if ($uniqueItems) {
      for (let j = 0; j < length; j++) {
        const a = instance[j];
        const ao = typeof a === "object" && a !== null;
        for (let k = 0; k < length; k++) {
          if (j === k) {
            continue;
          }
          const b = instance[k];
          const bo = typeof b === "object" && b !== null;
          if (a === b || ao && bo && deepCompareStrict(a, b)) {
            errors.push({
              instanceLocation,
              keyword: "uniqueItems",
              keywordLocation: `${schemaLocation}/uniqueItems`,
              error: `Duplicate items at indexes ${j} and ${k}.`
            });
            j = Number.MAX_SAFE_INTEGER;
            k = Number.MAX_SAFE_INTEGER;
          }
        }
      }
    }
  } else if (instanceType === "number") {
    if (draft === "4") {
      if ($minimum !== void 0 && ($exclusiveMinimum === true && instance <= $minimum || instance < $minimum)) {
        errors.push({
          instanceLocation,
          keyword: "minimum",
          keywordLocation: `${schemaLocation}/minimum`,
          error: `${instance} is less than ${$exclusiveMinimum ? "or equal to " : ""} ${$minimum}.`
        });
      }
      if ($maximum !== void 0 && ($exclusiveMaximum === true && instance >= $maximum || instance > $maximum)) {
        errors.push({
          instanceLocation,
          keyword: "maximum",
          keywordLocation: `${schemaLocation}/maximum`,
          error: `${instance} is greater than ${$exclusiveMaximum ? "or equal to " : ""} ${$maximum}.`
        });
      }
    } else {
      if ($minimum !== void 0 && instance < $minimum) {
        errors.push({
          instanceLocation,
          keyword: "minimum",
          keywordLocation: `${schemaLocation}/minimum`,
          error: `${instance} is less than ${$minimum}.`
        });
      }
      if ($maximum !== void 0 && instance > $maximum) {
        errors.push({
          instanceLocation,
          keyword: "maximum",
          keywordLocation: `${schemaLocation}/maximum`,
          error: `${instance} is greater than ${$maximum}.`
        });
      }
      if ($exclusiveMinimum !== void 0 && instance <= $exclusiveMinimum) {
        errors.push({
          instanceLocation,
          keyword: "exclusiveMinimum",
          keywordLocation: `${schemaLocation}/exclusiveMinimum`,
          error: `${instance} is less than ${$exclusiveMinimum}.`
        });
      }
      if ($exclusiveMaximum !== void 0 && instance >= $exclusiveMaximum) {
        errors.push({
          instanceLocation,
          keyword: "exclusiveMaximum",
          keywordLocation: `${schemaLocation}/exclusiveMaximum`,
          error: `${instance} is greater than or equal to ${$exclusiveMaximum}.`
        });
      }
    }
    if ($multipleOf !== void 0) {
      if (!isMultipleOf(instance, $multipleOf)) {
        errors.push({
          instanceLocation,
          keyword: "multipleOf",
          keywordLocation: `${schemaLocation}/multipleOf`,
          error: `${instance} is not a multiple of ${$multipleOf}.`
        });
      }
    }
  } else if (instanceType === "string") {
    const length = $minLength === void 0 && $maxLength === void 0 ? 0 : ucs2length(instance);
    if ($minLength !== void 0 && length < $minLength) {
      errors.push({
        instanceLocation,
        keyword: "minLength",
        keywordLocation: `${schemaLocation}/minLength`,
        error: `String is too short (${length} < ${$minLength}).`
      });
    }
    if ($maxLength !== void 0 && length > $maxLength) {
      errors.push({
        instanceLocation,
        keyword: "maxLength",
        keywordLocation: `${schemaLocation}/maxLength`,
        error: `String is too long (${length} > ${$maxLength}).`
      });
    }
    if ($pattern !== void 0 && !new RegExp($pattern, "u").test(instance)) {
      errors.push({
        instanceLocation,
        keyword: "pattern",
        keywordLocation: `${schemaLocation}/pattern`,
        error: `String does not match pattern.`
      });
    }
    if ($format !== void 0 && format[$format] && !format[$format](instance)) {
      errors.push({
        instanceLocation,
        keyword: "format",
        keywordLocation: `${schemaLocation}/format`,
        error: `String does not match format "${$format}".`
      });
    }
  }
  return { valid: errors.length === 0, errors };
}

// ../../node_modules/.pnpm/@cfworker+json-schema@4.1.8/node_modules/@cfworker/json-schema/dist/esm/validator.js
var Validator = class {
  schema;
  draft;
  shortCircuit;
  lookup;
  constructor(schema, draft = "2019-09", shortCircuit = true) {
    this.schema = schema;
    this.draft = draft;
    this.shortCircuit = shortCircuit;
    this.lookup = dereference(schema);
  }
  validate(instance) {
    return validate(instance, this.schema, this.draft, this.lookup, this.shortCircuit);
  }
  addSchema(schema, id) {
    if (id) {
      schema = { ...schema, $id: id };
    }
    dereference(schema, this.lookup);
  }
};

// ../core/src/jsonSchema.ts
var DRAFTS = [
  [/draft-04/, "4"],
  [/draft-07/, "7"],
  [/2019-09/, "2019-09"],
  [/2020-12/, "2020-12"]
];
var validators = /* @__PURE__ */ new Map();
var MAX_CACHED = 200;
function compile(text) {
  const cached = validators.get(text);
  if (cached) return { validator: cached };
  let schema;
  try {
    schema = JSON.parse(text);
  } catch {
    return { problem: "The JSON Schema isn't valid JSON" };
  }
  if (typeof schema !== "boolean" && (typeof schema !== "object" || schema === null)) {
    return { problem: "A JSON Schema is an object (or true/false)" };
  }
  if (Array.isArray(schema)) return { problem: "A JSON Schema is an object, not an array" };
  const declared = typeof schema === "object" && "$schema" in schema && typeof schema.$schema === "string" ? schema.$schema : "";
  const draft = DRAFTS.find(([pattern]) => pattern.test(declared))?.[1] ?? "2020-12";
  try {
    const validator = new Validator(schema, draft, false);
    validator.validate(null);
    if (validators.size >= MAX_CACHED) validators.clear();
    validators.set(text, validator);
    return { validator };
  } catch (error) {
    return {
      problem: `The JSON Schema can't be used: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`
    };
  }
}
function jsonSchemaProblem(text) {
  const compiled = compile(text);
  return "problem" in compiled ? compiled.problem : void 0;
}
var WRAPPERS = {
  properties: true,
  patternProperties: true,
  additionalProperties: true,
  items: true,
  prefixItems: true,
  additionalItems: true,
  unevaluatedProperties: true,
  unevaluatedItems: true,
  contains: true,
  $ref: true,
  $recursiveRef: true,
  $dynamicRef: true,
  allOf: true,
  dependentSchemas: true
};
function instancePath(path, pointer, value) {
  let out = path;
  let current = value;
  for (const raw of pointer.replace(/^#\/?/, "").split("/")) {
    if (raw === "") continue;
    const key = decodeURIComponent(raw).replaceAll("~1", "/").replaceAll("~0", "~");
    if (Array.isArray(current)) {
      out += `[${key}]`;
      current = current[Number(key)];
      continue;
    }
    out += /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
    current = typeof current === "object" && current !== null ? current[key] : void 0;
  }
  return out;
}
function jsonSchemaIssues(schemaText, value, path, name) {
  const compiled = compile(schemaText);
  if ("problem" in compiled) return [{ path, code: "jsonSchema", message: compiled.problem }];
  const result = compiled.validator.validate(value);
  if (result.valid) return [];
  const deeper = (error) => result.errors.some(
    (other) => other !== error && other.instanceLocation.startsWith(
      error.instanceLocation.endsWith("/") ? error.instanceLocation : `${error.instanceLocation}/`
    )
  );
  const issues = /* @__PURE__ */ new Map();
  for (const error of result.errors) {
    if (WRAPPERS[error.keyword] && deeper(error)) continue;
    const at = instancePath(path, error.instanceLocation, value);
    const key = `${at}
${error.error}`;
    const problem = error.keyword === "false" ? "isn't allowed here" : error.error.replace(/^Instance /, "the value ").replace(/\.$/, "");
    issues.set(key, {
      path: at,
      code: "jsonSchema",
      message: `${name}${at === path ? "" : ` (${at.slice(path.length).replace(/^\./, "")})`}: ${problem}`
    });
  }
  return [...issues.values()];
}

// ../core/src/ids.ts
var ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
function newId(prefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  let id = `${prefix}_`;
  for (const byte of bytes) id += ID_ALPHABET.charAt(byte % ID_ALPHABET.length);
  return id;
}
var API_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
var RESERVED_FIELD_API_IDS = [
  "id",
  "createdAt",
  "updatedAt",
  "publishedAt",
  "createdBy",
  "updatedBy",
  "publishedBy",
  "stage",
  "locale",
  "localizations",
  "documentInStages",
  "history",
  "versions",
  "scheduledIn",
  "status",
  "__typename"
];
var RESERVED_MODEL_API_IDS = [
  "Query",
  "Mutation",
  "Subscription",
  "Asset",
  "User",
  "Node",
  "Locale",
  "Stage",
  "Date",
  "DateTime",
  "Json",
  "Location",
  // Color fields' output types (FT-10).
  "Color",
  "ColorRgba",
  "RichText",
  "Assets",
  "AssetTransform",
  "FocalPoint",
  "ImageFit",
  "ImageFormat",
  "AssetKind",
  // The change feed: its types, and `Changes` as a plural would shadow the `changes` query.
  "ContentChange",
  "ContentChangePage",
  "Changes",
  // Taxonomy fields resolve to this shared type (docs/TAXONOMIES.md).
  "TaxonomyTerm",
  // Connections and entry versions (API-01, PUB-03): their shared types.
  "PageInfo",
  "Aggregate",
  "EntryVersion",
  "EntryVersionData",
  // Geo queries on location fields (docs/GEO.md): their input types.
  "LocationInput",
  "LocationDistanceInput",
  "LocationBoundsInput"
];

// ../core/src/localizedData.ts
var ITEM_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

// ../core/src/remote.ts
import { v as v2 } from "convex/values";
var remoteRequestV = v2.object({
  /** REST: the HTTP method (GET by default). GraphQL sources always POST. */
  method: v2.optional(v2.union(v2.literal("GET"), v2.literal("POST"))),
  /** REST: the path and query string after the source's base URL; values are URL-encoded. */
  path: v2.optional(v2.string()),
  /** REST POST: the JSON body, as a template (see `renderJsonTemplate`). */
  body: v2.optional(v2.string()),
  /** GraphQL: the query document sent to the source. */
  query: v2.optional(v2.string()),
  /** GraphQL: the variables object, as a JSON template. */
  variables: v2.optional(v2.string()),
  /**
   * Where the value sits in the response (GraphQL: in `data`): a dot path where `[]` maps over
   * a list, e.g. `products.edges[].node`. Empty: the whole response.
   */
  resultPath: v2.optional(v2.string())
});
var EXTERNAL_REFERENCE_KEYS = {
  source: true,
  type: true,
  id: true,
  label: true
};
function isExternalReferenceValue(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) && "source" in value && typeof value.source === "string" && "type" in value && typeof value.type === "string" && "id" in value && typeof value.id === "string" && value.id.length > 0 && (!("label" in value) || value.label === void 0 || typeof value.label === "string") && Object.keys(value).every((key) => EXTERNAL_REFERENCE_KEYS[key]);
}
var PLACEHOLDER = /\{\{\s*([A-Za-z_]\w*(?:\.\w+)*)\s*\}\}/g;
var QUOTED_PLACEHOLDER = /"\{\{\s*([A-Za-z_]\w*(?:\.\w+)*)\s*\}\}"/g;
function templateVariables(template) {
  return [...template.matchAll(PLACEHOLDER)].flatMap((match) => match[1] ? [match[1]] : []);
}
function lookupVariable(vars, path) {
  let value = vars;
  for (const key of path.split(".")) {
    if (typeof value !== "object" || value === null || !Object.hasOwn(value, key)) return void 0;
    value = value[key];
  }
  return value;
}
var asText = (value) => value === void 0 || value === null ? "" : typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : JSON.stringify(value);
function renderJsonTemplate(template, vars) {
  if (template.trim() === "") return void 0;
  const typed = template.replace(
    QUOTED_PLACEHOLDER,
    (_match, path) => JSON.stringify(lookupVariable(vars, path) ?? null)
  );
  const text = typed.replace(
    PLACEHOLDER,
    (_match, path) => JSON.stringify(asText(lookupVariable(vars, path))).slice(1, -1)
  );
  return JSON.parse(text);
}
function requestTemplates(request) {
  return [request.path, request.body, request.variables].filter(
    (template) => template !== void 0
  );
}
function requestProblems(request, allowed) {
  const problems = [];
  if (!request.path && !request.query) {
    problems.push("A remote request needs a path (REST) or a query (GraphQL)");
  }
  for (const template of requestTemplates(request)) {
    for (const variable of templateVariables(template)) {
      const root = variable.split(".")[0] ?? "";
      if (!allowed.includes(root)) {
        problems.push(
          `{{${variable}}} isn't available here; use ${allowed.map((name) => `{{${name}\u2026}}`).join(", ")}`
        );
      }
    }
  }
  for (const [name, template] of [
    ["variables", request.variables],
    ["body", request.body]
  ]) {
    if (template === void 0) continue;
    try {
      renderJsonTemplate(template, {});
    } catch {
      problems.push(`The ${name} template isn't JSON once its placeholders are filled in`);
    }
  }
  return problems;
}
function remoteFieldProblems(model, field) {
  const config = field.config ?? {};
  const problems = [];
  const remote = field.type === "remote" || field.type === "externalReference";
  if (!remote) {
    if (config.remoteSourceId ?? config.remoteType ?? config.remoteRequest) {
      problems.push("Only remote and external reference fields have a remote source");
    }
    return problems;
  }
  if (!config.remoteSourceId) problems.push("Choose the remote source this field reads");
  if (!config.remoteType) problems.push("Choose the remote type this field returns");
  if (field.type === "externalReference") {
    if (config.remoteRequest) {
      problems.push("An external reference reads its records with its source's lookup request");
    }
    return problems;
  }
  if (field.required || field.initialValue !== void 0) {
    problems.push("A remote field is fetched, not entered, so it can't be required or preset");
  }
  if (!config.remoteRequest) {
    problems.push("A remote field needs a request");
    return problems;
  }
  problems.push(...requestProblems(config.remoteRequest, ["doc", "locale"]));
  for (const variable of requestTemplates(config.remoteRequest).flatMap(templateVariables)) {
    const [root, apiId] = variable.split(".");
    if (root !== "doc" || apiId === void 0 || apiId === "id") continue;
    const target = model.fields.find((candidate) => candidate.apiId === apiId);
    if (!target || target.type === "remote") {
      problems.push(`{{${variable}}}: "${model.apiId}" has no stored field "${apiId}"`);
    }
  }
  return problems;
}

// ../core/src/validateEntry.ts
var MAX_INDEXED_STRING_LENGTH = 1024;
var SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
var SLUG_PATH_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/;
var EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
var COLOR_PATTERN = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
var DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
function validateEntryData(model, snapshot, apiData, options) {
  const errors = [];
  validateObject(model, snapshot, apiData, "", options.mode, errors, /* @__PURE__ */ new Set());
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}
function isMissingValue(value) {
  return value === void 0 || value === null || value === "" || Array.isArray(value) && value.length === 0;
}
function validateObject(model, snapshot, data, prefix, mode, errors, ids) {
  const push = (path, code, message) => errors.push({ path, code, message });
  const known = new Set(model.fields.map((field) => field.apiId));
  for (const key of Object.keys(data)) {
    if (!known.has(key)) {
      push(`${prefix}${key}`, "unknownField", `"${model.apiId}" has no field "${key}"`);
    }
  }
  const states = fieldConditionStates(model, data);
  const start = errors.length;
  const hidden = [];
  for (const field of model.fields) {
    const path = `${prefix}${field.apiId}`;
    const value = data[field.apiId];
    const state = states[field.apiId];
    if (state && !state.visible) hidden.push(path);
    if (mode === "publish" && (state?.required ?? field.required) && isMissingValue(value)) {
      push(path, "required", `${field.displayName} is required`);
      continue;
    }
    if (value === void 0 || value === null) continue;
    if (!field.list) {
      validateItem(field, snapshot, value, path, mode, errors, ids);
      continue;
    }
    if (!Array.isArray(value)) {
      push(path, "type", `${field.displayName} must be a list`);
      continue;
    }
    const { minItems, maxItems } = field.validations ?? {};
    if (minItems !== void 0 && value.length < minItems) {
      push(path, "minItems", `${field.displayName} needs at least ${minItems} items`);
    }
    if (maxItems !== void 0 && value.length > maxItems) {
      push(path, "maxItems", `${field.displayName} allows at most ${maxItems} items`);
    }
    value.forEach((item, index) => {
      validateItem(field, snapshot, item, `${path}[${index}]`, mode, errors, ids);
    });
  }
  if (hidden.length === 0) return;
  const kept = errors.filter(
    (error, index) => index < start || SHAPE_CODES[error.code] || !hidden.some(
      (path) => error.path === path || error.path.startsWith(`${path}.`) || error.path.startsWith(`${path}[`)
    )
  );
  errors.splice(0, errors.length, ...kept);
}
var SHAPE_CODES = {
  type: true,
  enumValue: true,
  componentType: true,
  unknownField: true,
  duplicateId: true
};
function validateItem(field, snapshot, value, path, mode, errors, ids) {
  const push = (code, message) => {
    errors.push({ path, code, message });
  };
  const name = field.displayName;
  const validations = field.validations ?? {};
  switch (field.type) {
    case "string":
    case "text":
    case "markdown":
    case "code":
    case "slug":
    case "email":
    case "url":
    case "color":
    case "date":
    case "datetime": {
      const text = field.type === "color" ? colorInput(value) : value;
      if (typeof text !== "string") return push("type", `${name} must be text`);
      const formatError = stringFormatError(field, text);
      if (formatError) return push("type", `${name} ${formatError}`);
      const length = [...text].length;
      if (validations.minLength !== void 0 && length < validations.minLength) {
        push("minLength", `${name} must be at least ${validations.minLength} characters`);
      }
      if (validations.maxLength !== void 0 && length > validations.maxLength) {
        push("maxLength", `${name} must be at most ${validations.maxLength} characters`);
      } else if (field.unique && text.length > MAX_INDEXED_STRING_LENGTH) {
        push("maxLength", `${name} must be at most ${MAX_INDEXED_STRING_LENGTH} characters`);
      }
      if (validations.pattern) {
        const { regex: regex2, flags, message } = validations.pattern;
        if (!new RegExp(regex2, flags).test(text)) {
          push("pattern", message ?? `${name} doesn't match the required pattern`);
        }
      }
      return;
    }
    case "int":
    case "float": {
      const valid = typeof value === "number" && Number.isFinite(value) && (field.type === "float" || Number.isInteger(value));
      if (!valid) {
        return push("type", `${name} must be ${field.type === "int" ? "an integer" : "a number"}`);
      }
      if (validations.min !== void 0 && value < validations.min) {
        push("min", `${name} must be at least ${validations.min}`);
      }
      if (validations.max !== void 0 && value > validations.max) {
        push("max", `${name} must be at most ${validations.max}`);
      }
      return;
    }
    case "boolean":
      if (typeof value !== "boolean") push("type", `${name} must be true or false`);
      return;
    // JSON fields: any value, or one matching the field's JSON Schema (jsonSchema.ts).
    case "json":
      if (field.config?.jsonSchema !== void 0) {
        errors.push(...jsonSchemaIssues(field.config.jsonSchema, value, path, name));
      }
      return;
    case "location": {
      const valid = typeof value === "object" && value !== null && "lat" in value && "lng" in value && typeof value.lat === "number" && typeof value.lng === "number" && Math.abs(value.lat) <= 90 && Math.abs(value.lng) <= 180;
      if (!valid) push("type", `${name} must be {lat: -90..90, lng: -180..180}`);
      return;
    }
    case "enum": {
      const enumeration = snapshot.enumerations.find((e) => e.id === field.config?.enumerationId);
      if (typeof value !== "string" || !enumeration?.values.some((v3) => v3.apiId === value)) {
        push(
          "enumValue",
          `${name} must be one of: ${enumeration?.values.map((v3) => v3.apiId).join(", ")}`
        );
      }
      return;
    }
    case "reference":
      if (typeof value !== "string" || value.length === 0)
        push("type", `${name} must be an entry id`);
      return;
    case "asset":
      if (typeof value !== "string" || value.length === 0)
        push("type", `${name} must be an asset id`);
      return;
    // Taxonomies: a term id; which terms are allowed is checked against the terms (taxonomy.ts).
    case "taxonomy":
      if (typeof value !== "string" || value.length === 0)
        push("type", `${name} must be a taxonomy term id`);
      return;
    // Remote content (docs/REMOTE-CONTENT.md): a remote field is fetched, never stored; an
    // external reference is checked for its shape only (the source isn't called on save).
    case "remote":
      push("type", `${name} is fetched from its remote source and can't be set`);
      return;
    case "externalReference":
      if (!isExternalReferenceValue(value) || value.source !== field.config?.remoteSourceId || value.type !== field.config?.remoteType) {
        push(
          "type",
          `${name} must be {source: "${field.config?.remoteSourceId}", type: "${field.config?.remoteType}", id, label?}`
        );
      }
      return;
    case "richText": {
      const parsed = parseRichText(value, richTextEmbedKinds(field));
      if ("problem" in parsed) return push("type", `${name} ${parsed.problem}`);
      richTextComponents(parsed.document).forEach((item, index) => {
        validateComponentItem(
          field,
          snapshot,
          item,
          `${path}.components[${index}]`,
          mode,
          errors,
          ids
        );
      });
      return;
    }
    case "component": {
      if (!isComponentValue(value)) {
        return push("type", `${name} must be {id?, component, data}`);
      }
      validateComponentItem(field, snapshot, value, path, mode, errors, ids);
      return;
    }
  }
}
function validateComponentItem(field, snapshot, value, path, mode, errors, ids) {
  const push = (code, message) => {
    errors.push({ path, code, message });
  };
  const name = field.displayName;
  const id = value.id;
  if (id !== void 0) {
    if (typeof id !== "string" || !ITEM_ID_PATTERN.test(id)) {
      push("type", `${name} item ids must be 1-64 letters, digits, "_" or "-"`);
    } else if (ids.has(id)) {
      push("duplicateId", `${name} item id "${id}" is used twice in the entry`);
    } else {
      ids.add(id);
    }
  }
  const allowed = field.config?.allowedComponentIds ?? [];
  const component = snapshot.models.find(
    (model) => model.kind === "component" && model.apiId === value.component && allowed.includes(model.id)
  );
  if (!component) {
    push("componentType", `${name} doesn't allow component "${value.component}"`);
    return;
  }
  validateObject(component, snapshot, value.data, `${path}.`, mode, errors, ids);
}
function stringFormatError(field, value) {
  switch (field.type) {
    case "slug":
      if (field.config?.slugTemplate !== void 0) {
        return SLUG_PATH_PATTERN.test(value) ? void 0 : "must be lowercase words joined by single dashes, with / between path segments";
      }
      return SLUG_PATTERN.test(value) ? void 0 : "must be lowercase words joined by single dashes";
    case "email":
      return EMAIL_PATTERN.test(value) ? void 0 : "must be an email address";
    case "url":
      try {
        const { protocol } = new URL(value);
        return protocol === "http:" || protocol === "https:" ? void 0 : "must be an http(s) URL";
      } catch {
        return "must be an http(s) URL";
      }
    case "color":
      return COLOR_PATTERN.test(value) ? void 0 : "must be a hex color like #1e293b";
    case "date":
      return DATE_PATTERN.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) ? void 0 : "must be a date like 2026-12-05";
    case "datetime":
      return value.endsWith("Z") && Number.isFinite(Date.parse(value)) ? void 0 : "must be an ISO-8601 UTC date-time ending in Z";
    default:
      return void 0;
  }
}

// ../core/src/conditions.ts
var CONDITION_KEYS = ["showWhen", "requiredWhen"];
var COMPARABLE_CONDITION_TYPES = {
  string: "string",
  text: "string",
  markdown: "string",
  code: "string",
  slug: "string",
  email: "string",
  url: "string",
  color: "string",
  date: "string",
  datetime: "string",
  enum: "string",
  taxonomy: "string",
  int: "number",
  float: "number",
  boolean: "boolean"
};
function conditionFieldIds(field) {
  return CONDITION_KEYS.flatMap((key) => field.config?.[key]?.rules ?? []).map(
    (rule) => rule.fieldId
  );
}
var contains = (value, expected) => Array.isArray(value) ? value.some((item) => item === expected) : value === expected;
function ruleHolds(rule, value) {
  switch (rule.op) {
    case "eq":
      return contains(value, rule.value);
    case "not":
      return !contains(value, rule.value);
    case "in":
      return Array.isArray(rule.value) && rule.value.some((expected) => contains(value, expected));
    case "isEmpty":
      return isMissingValue(value);
    case "isNotEmpty":
      return !isMissingValue(value);
  }
}
function fieldConditionStates(model, data) {
  const byId = new Map(model.fields.map((field) => [field.id, field]));
  const visible = /* @__PURE__ */ new Map();
  const visiting = /* @__PURE__ */ new Set();
  const holds = (condition) => {
    const results = condition.rules.map((rule) => {
      const other = byId.get(rule.fieldId);
      const value = other && isVisible(other) ? data[other.apiId] : void 0;
      return ruleHolds(rule, value);
    });
    return condition.match === "any" ? results.some(Boolean) : results.every(Boolean);
  };
  const isVisible = (field) => {
    const known = visible.get(field.id);
    if (known !== void 0) return known;
    const condition = field.config?.showWhen;
    if (!condition || visiting.has(field.id)) return true;
    visiting.add(field.id);
    const result = holds(condition);
    visiting.delete(field.id);
    visible.set(field.id, result);
    return result;
  };
  const states = {};
  for (const field of model.fields) {
    const shown = isVisible(field);
    const requiredWhen = field.config?.requiredWhen;
    states[field.apiId] = {
      visible: shown,
      required: shown && (field.required || requiredWhen !== void 0 && holds(requiredWhen))
    };
  }
  return states;
}
function checkFieldConditions(model, enumerationsById, modelPath) {
  const issues = [];
  const byId = new Map(model.fields.map((field) => [field.id, field]));
  for (const field of model.fields) {
    for (const key of CONDITION_KEYS) {
      const condition = field.config?.[key];
      if (!condition) continue;
      const path = `${modelPath}.fields.${field.apiId}.config.${key}`;
      const push = (message) => issues.push({ path, message });
      if (condition.rules.length === 0) push("A condition needs at least one rule");
      for (const rule of condition.rules) {
        const other = byId.get(rule.fieldId);
        if (rule.fieldId === field.id) {
          push(`"${field.apiId}" can't depend on itself`);
          continue;
        }
        if (!other) {
          push(`Field "${rule.fieldId}" doesn't exist in "${model.apiId}"`);
          continue;
        }
        if (rule.op === "isEmpty" || rule.op === "isNotEmpty") {
          if (rule.value !== void 0) push(`"${rule.op}" takes no value`);
          continue;
        }
        const kind = COMPARABLE_CONDITION_TYPES[other.type];
        if (!kind) {
          push(
            `"${rule.op}" can't compare ${other.type} field "${other.apiId}"; use isEmpty or isNotEmpty`
          );
          continue;
        }
        const values = rule.op === "in" ? Array.isArray(rule.value) ? rule.value : [] : [rule.value];
        if (rule.op === "in" && values.length === 0) {
          push(`"in" needs a list of values for "${other.apiId}"`);
          continue;
        }
        if (values.some((value) => typeof value !== kind)) {
          push(`"${other.apiId}" is compared with a ${kind} value`);
          continue;
        }
        if (other.type === "enum") {
          const enumeration = enumerationsById.get(other.config?.enumerationId ?? "");
          for (const value of values) {
            if (enumeration && !enumeration.values.some((option) => option.apiId === value)) {
              push(`"${String(value)}" isn't a value of enumeration "${enumeration.apiId}"`);
            }
          }
        }
      }
    }
  }
  return [...issues, ...conditionCycles(model, modelPath)];
}
function conditionCycles(model, modelPath) {
  const byId = new Map(model.fields.map((field) => [field.id, field]));
  const issues = [];
  const done = /* @__PURE__ */ new Set();
  const stack = [];
  const visit = (id) => {
    if (done.has(id)) return;
    const at = stack.indexOf(id);
    if (at !== -1) {
      const loop = [...stack.slice(at), id].map((fieldId) => byId.get(fieldId)?.apiId ?? fieldId);
      issues.push({
        path: `${modelPath}.fields.${loop[0]}.config`,
        message: `Conditions depend on each other in a loop: ${loop.join(" \u2192 ")}`
      });
      return;
    }
    const field = byId.get(id);
    if (!field) return;
    stack.push(id);
    for (const next of conditionFieldIds(field)) {
      if (next !== id) visit(next);
    }
    stack.pop();
    done.add(id);
  };
  for (const field of model.fields) visit(field.id);
  return issues;
}
function pruneConditions(model, fieldId) {
  for (const field of model.fields) {
    const config = field.config;
    if (!config) continue;
    for (const key of CONDITION_KEYS) {
      const condition = config[key];
      if (!condition?.rules.some((rule) => rule.fieldId === fieldId)) continue;
      const rules = condition.rules.filter((rule) => rule.fieldId !== fieldId);
      if (rules.length > 0) config[key] = { ...condition, rules };
      else delete config[key];
    }
  }
}
function renameConditionValues(snapshot, enumerationId, renamed) {
  if (renamed.size === 0) return;
  const rename = (value) => typeof value === "string" ? renamed.get(value) ?? value : value;
  for (const model of snapshot.models) {
    const enumFields = new Set(
      model.fields.filter((field) => field.type === "enum" && field.config?.enumerationId === enumerationId).map((field) => field.id)
    );
    if (enumFields.size === 0) continue;
    for (const field of model.fields) {
      for (const key of CONDITION_KEYS) {
        const condition = field.config?.[key];
        if (!condition) continue;
        for (const rule of condition.rules) {
          if (!enumFields.has(rule.fieldId) || rule.value === void 0) continue;
          rule.value = Array.isArray(rule.value) ? rule.value.map(rename) : rename(rule.value);
        }
      }
    }
  }
}

// ../core/src/assetRules.ts
var RATIO = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/;
function parseAspectRatio(text) {
  const match = RATIO.exec(text.trim());
  const width = Number(match?.[1]);
  const height = Number(match?.[2]);
  return match && width > 0 && height > 0 ? width / height : null;
}
function assetRulesProblems(rules) {
  const problems = [];
  const counts = [
    ["minBytes", rules.minBytes],
    ["maxBytes", rules.maxBytes],
    ["minWidth", rules.minWidth],
    ["maxWidth", rules.maxWidth],
    ["minHeight", rules.minHeight],
    ["maxHeight", rules.maxHeight]
  ];
  for (const [name, value] of counts) {
    if (value !== void 0 && (!Number.isInteger(value) || value < 0)) {
      problems.push(`The asset rule ${name} must be a whole number of at least 0`);
    }
  }
  const ranges = [
    ["file size", rules.minBytes, rules.maxBytes],
    ["width", rules.minWidth, rules.maxWidth],
    ["height", rules.minHeight, rules.maxHeight]
  ];
  for (const [name, min, max] of ranges) {
    if (min !== void 0 && max !== void 0 && min > max) {
      problems.push(`The minimum ${name} is larger than the maximum`);
    }
  }
  if (rules.aspectRatio !== void 0 && parseAspectRatio(rules.aspectRatio) === null) {
    problems.push(`"${rules.aspectRatio}" isn't an aspect ratio like 16:9`);
  }
  return problems;
}

// ../core/src/fieldTypes.ts
var INDEXABLE_TYPES = {
  string: true,
  slug: true,
  email: true,
  url: true,
  int: true,
  float: true,
  boolean: true,
  date: true,
  datetime: true,
  enum: true,
  taxonomy: true
};
var GEO_INDEXABLE_TYPES = {
  location: true
};
var UNIQUE_CAPABLE_TYPES = {
  string: true,
  slug: true,
  email: true,
  url: true,
  int: true,
  float: true,
  date: true,
  datetime: true
};
var SEARCHABLE_TYPES = {
  string: true,
  text: true,
  markdown: true,
  slug: true,
  richText: true,
  code: true
};
var CODE_LANGUAGES = [
  "plaintext",
  "bash",
  "c",
  "cpp",
  "csharp",
  "css",
  "dockerfile",
  "go",
  "graphql",
  "html",
  "java",
  "javascript",
  "json",
  "jsx",
  "kotlin",
  "markdown",
  "python",
  "ruby",
  "rust",
  "sql",
  "swift",
  "toml",
  "tsx",
  "typescript",
  "yaml"
];
var NON_LOCALIZABLE_TYPES = {
  reference: true,
  // A remote field has no stored value; `{{locale}}` in its request reads per locale instead.
  remote: true
};

// ../core/src/slugTemplate.ts
var TEMPLATE_VALUE_TYPES = {
  string: true,
  slug: true,
  int: true,
  float: true,
  enum: true,
  date: true,
  datetime: true
};
var MAX_HOPS = 2;
function parse(template) {
  const pieces = [];
  let rest = template;
  while (rest.length > 0) {
    const open = rest.indexOf("{");
    const close = rest.indexOf("}");
    if (close !== -1 && (open === -1 || close < open)) {
      return { problem: 'A slug template has a "}" without its "{"' };
    }
    if (open === -1) {
      pieces.push(rest);
      break;
    }
    if (open > 0) pieces.push(rest.slice(0, open));
    const end = rest.indexOf("}", open);
    if (end === -1) return { problem: 'A slug template has a "{" without its "}"' };
    const path = rest.slice(open + 1, end).split(".");
    if (path.some((segment) => !/^[A-Za-z0-9_]+$/.test(segment))) {
      return { problem: `"{${rest.slice(open + 1, end)}}" isn't a field path like {title}` };
    }
    if (path.length > MAX_HOPS + 1) {
      return { problem: `A slug template follows at most ${MAX_HOPS} references` };
    }
    pieces.push(path);
    rest = rest.slice(end + 1);
  }
  if (!pieces.some((piece) => typeof piece !== "string")) {
    return { problem: "A slug template needs at least one {field}" };
  }
  return { pieces };
}
function resolve(model, snapshot, template, by) {
  const parsed = parse(template);
  if ("problem" in parsed) return parsed;
  const pieces = [];
  for (const piece of parsed.pieces) {
    if (typeof piece === "string") {
      pieces.push(piece);
      continue;
    }
    const chain = [];
    let current = model;
    for (const [index, name] of piece.entries()) {
      const field = current?.fields.find(
        (candidate) => candidate[by] === name
      );
      const shown = `{${piece.join(".")}}`;
      if (!current || !field) {
        return {
          problem: `${shown} names a field that doesn't exist in ${current?.apiId ?? "it"}`
        };
      }
      chain.push(field);
      if (index === piece.length - 1) {
        if (!TEMPLATE_VALUE_TYPES[field.type] || field.list) {
          return {
            problem: `${shown} reads a ${field.list ? "list" : field.type} field; a slug template reads single text, number, enum or date fields`
          };
        }
        break;
      }
      const targets = field.config?.allowedModelIds ?? [];
      if (field.type !== "reference" || field.list || targets.length !== 1 || field.config?.inverseOf) {
        return {
          problem: `${shown}: only a single reference to one model can be followed in a slug template`
        };
      }
      current = snapshot.models.find((candidate) => candidate.id === targets[0]);
    }
    pieces.push(chain);
  }
  return pieces;
}
function slugTemplatePieces(model, snapshot, template) {
  return resolve(model, snapshot, template, "id");
}
function slugTemplateProblems(model, snapshot, field) {
  const template = field.config?.slugTemplate;
  if (template === void 0) return [];
  if (field.type !== "slug") return ["Only slug fields have a slug template"];
  const problems = [];
  if (field.config?.slugSourceFieldId !== void 0) {
    problems.push("A slug field is generated from a source field or a template, not both");
  }
  if (model.kind === "component") {
    problems.push(
      "Slug templates work on fields of models; components have no entries of their own"
    );
  }
  const pieces = slugTemplatePieces(model, snapshot, template);
  if ("problem" in pieces) return [...problems, pieces.problem];
  if (pieces.some((piece) => typeof piece !== "string" && piece[0]?.id === field.id)) {
    problems.push("A slug template can't read the slug itself");
  }
  return problems;
}
function convert(model, snapshot, template, from) {
  const pieces = resolve(model, snapshot, template, from);
  if ("problem" in pieces) return pieces;
  const to = from === "id" ? "apiId" : "id";
  return {
    template: pieces.map(
      (piece) => typeof piece === "string" ? piece : `{${piece.map((field) => field[to]).join(".")}}`
    ).join("")
  };
}
var slugTemplateFromApiIds = (model, snapshot, template) => convert(model, snapshot, template, "apiId");

// ../core/src/fieldSettings.ts
function fieldSettingProblems(model, snapshot, field) {
  const problems = [];
  const config = field.config ?? {};
  if (field.deprecationReason !== void 0 && !field.deprecated) {
    problems.push("Only a deprecated field has a deprecation reason");
  }
  problems.push(...slugTemplateProblems(model, snapshot, field));
  if (config.jsonSchema !== void 0) {
    if (field.type !== "json") problems.push("Only JSON fields have a JSON Schema");
    else {
      const problem = jsonSchemaProblem(config.jsonSchema);
      if (problem) problems.push(problem);
    }
  }
  if (config.codeLanguage !== void 0) {
    if (field.type !== "code") problems.push("Only code fields have a language");
    else if (!CODE_LANGUAGES.includes(config.codeLanguage)) {
      problems.push(
        `"${config.codeLanguage}" isn't a code language; use one of ${CODE_LANGUAGES.join(", ")}`
      );
    }
  }
  if (config.assetRules !== void 0) {
    if (field.type !== "asset" && !(field.type === "richText" && config.allowAssetEmbeds)) {
      problems.push("Only asset fields and rich text fields embedding assets have asset rules");
    } else problems.push(...assetRulesProblems(config.assetRules));
  }
  return problems;
}

// ../core/src/hierarchy.ts
var HIERARCHY_FIELD_API_IDS = [
  "parent",
  "children",
  "ancestors",
  "path"
];

// ../core/src/migrationValue.ts
var NOT_FILLABLE = {
  component: "a component field's items",
  remote: "a remote field, which stores nothing"
};
function migrationFills(next, ops) {
  return ops.flatMap((op, opIndex) => {
    if (op.op !== "addField" && op.op !== "updateField" || op.migrationValue === void 0) {
      return [];
    }
    const fieldId = op.op === "addField" ? op.field.id : op.fieldId;
    const model = next.models.find((candidate) => candidate.id === op.modelId);
    const field = model?.fields.find((candidate) => candidate.id === fieldId);
    return model && field ? [{ opIndex, model, field, value: op.migrationValue }] : [];
  });
}
function migrationValueIssues(next, ops) {
  const issues = [];
  for (const { opIndex, model, field, value } of migrationFills(next, ops)) {
    const path = `models.${model.apiId}.fields.${field.apiId}.migrationValue`;
    const push = (message) => issues.push({ opIndex, path, message });
    if (!field.required) {
      push(
        "A migration value fills existing entries when a field becomes required; make it required"
      );
    }
    if (model.kind === "component") {
      push(
        "Fields of components can't take a migration value: their items live inside other entries"
      );
      continue;
    }
    const unfillable = NOT_FILLABLE[field.type];
    if (unfillable) {
      push(`A migration value can't fill ${unfillable}`);
      continue;
    }
    if (isMissingValue(value)) {
      push("A migration value can't be empty");
      continue;
    }
    const result = validateEntryData(model, next, { [field.apiId]: value }, { mode: "draft" });
    if (result.ok) continue;
    for (const error of result.errors) {
      push(`The migration value doesn't fit the field: ${error.message}`);
    }
  }
  return issues;
}

// ../core/src/variants.ts
var VARIANT_CAPABLE_TYPES = {
  string: true,
  text: true,
  markdown: true,
  code: true,
  slug: true,
  richText: true,
  int: true,
  float: true,
  boolean: true,
  date: true,
  datetime: true,
  json: true,
  color: true,
  location: true,
  enum: true,
  email: true,
  url: true
};
var VARIANT_FIELD_API_IDS = ["variant", "variants"];

// ../core/src/applyOps.ts
var MAX_FIELDS_PER_MODEL = 500;
var MAX_FILTERABLE_FIELDS_PER_MODEL = 64;
var SchemaError = class extends Error {
  issues;
  constructor(issues) {
    super(issues.map((issue) => `${issue.path}: ${issue.message}`).join("; "));
    this.name = "SchemaError";
    this.issues = issues;
  }
};
function applyOps(snapshot, ops) {
  const applied = applyOpsUnchecked(snapshot, ops);
  const issues = [
    ...applied.issues,
    ...checkInvariants(
      applied.next,
      applied.touchedBy,
      applied.deletedModels,
      applied.deletedEnumerations,
      applied.deletedTaxonomies
    ),
    // Migration values (FS-05): fit the field they fill (migrationValue.ts).
    ...migrationValueIssues(applied.next, ops)
  ];
  if (issues.length > 0) throw new SchemaError(issues);
  return applied.next;
}
function applyOpsUnchecked(snapshot, ops) {
  const next = structuredClone(snapshot);
  const issues = [];
  const touchedBy = /* @__PURE__ */ new Map();
  const deletedModels = /* @__PURE__ */ new Map();
  const deletedEnumerations = /* @__PURE__ */ new Map();
  const deletedTaxonomies = /* @__PURE__ */ new Map();
  const applyOp = (op, opIndex) => {
    const fail = (path, message) => {
      issues.push({ opIndex, path, message });
    };
    switch (op.op) {
      case "createModel": {
        if (next.models.some((model) => model.id === op.model.id)) {
          fail(`models.${op.model.apiId}`, `Model id "${op.model.id}" already exists`);
          return;
        }
        next.models.push(structuredClone(op.model));
        touchedBy.set(op.model.id, opIndex);
        return;
      }
      case "updateModel": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        assignPatch(model, op.patch);
        touchedBy.set(model.id, opIndex);
        return;
      }
      case "deleteModel": {
        const index = next.models.findIndex((candidate) => candidate.id === op.modelId);
        const model = next.models[index];
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        next.models.splice(index, 1);
        deletedModels.set(model.id, { opIndex, apiId: model.apiId });
        dropInverses(next, touchedBy, opIndex, (inverseOf) => inverseOf.modelId === model.id);
        return;
      }
      case "addField": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        if (model.fields.some((field) => field.id === op.field.id)) {
          return fail(
            `models.${model.apiId}.fields.${op.field.apiId}`,
            `Field id "${op.field.id}" already exists`
          );
        }
        const position = Math.min(
          Math.max(op.position ?? model.fields.length, 0),
          model.fields.length
        );
        model.fields.splice(position, 0, structuredClone(op.field));
        touchedBy.set(model.id, opIndex);
        return;
      }
      case "updateField": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        const field = model.fields.find((candidate) => candidate.id === op.fieldId);
        if (!field) {
          return fail(
            `models.${model.apiId}.fields.${op.fieldId}`,
            `Field "${op.fieldId}" not found`
          );
        }
        const inverseBefore = JSON.stringify(field.config?.inverseOf ?? null);
        assignPatch(field, op.patch);
        if (JSON.stringify(field.config?.inverseOf ?? null) !== inverseBefore) {
          fail(
            `models.${model.apiId}.fields.${field.apiId}`,
            "A field can't become, or stop being, the inverse of another field: delete it and add a new one"
          );
        }
        const allowed = field.config?.allowedModelIds ?? [];
        dropInverses(
          next,
          touchedBy,
          opIndex,
          (inverseOf, holder) => inverseOf.modelId === model.id && inverseOf.fieldId === field.id && !allowed.includes(holder.id)
        );
        touchedBy.set(model.id, opIndex);
        return;
      }
      case "deleteField": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        const index = model.fields.findIndex((candidate) => candidate.id === op.fieldId);
        if (index === -1) {
          return fail(
            `models.${model.apiId}.fields.${op.fieldId}`,
            `Field "${op.fieldId}" not found`
          );
        }
        model.fields.splice(index, 1);
        if (model.titleFieldId === op.fieldId) delete model.titleFieldId;
        for (const field of model.fields) {
          if (field.config?.slugSourceFieldId === op.fieldId) delete field.config.slugSourceFieldId;
        }
        pruneConditions(model, op.fieldId);
        touchedBy.set(model.id, opIndex);
        dropInverses(
          next,
          touchedBy,
          opIndex,
          (inverseOf) => inverseOf.modelId === model.id && inverseOf.fieldId === op.fieldId
        );
        return;
      }
      case "reorderFields": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        const byId = new Map(model.fields.map((field) => [field.id, field]));
        const listed = new Set(op.fieldIds);
        if (listed.size !== op.fieldIds.length || listed.size !== byId.size || op.fieldIds.some((id) => !byId.has(id))) {
          return fail(
            `models.${model.apiId}.fields`,
            `reorderFields must list exactly the current field ids of "${model.apiId}"`
          );
        }
        model.fields = op.fieldIds.map((id) => byId.get(id));
        touchedBy.set(model.id, opIndex);
        return;
      }
      case "createGroup": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        const groups = model.groups ?? [];
        if (groups.some((group) => group.id === op.group.id)) {
          return fail(
            `models.${model.apiId}.groups.${op.group.apiId}`,
            `Group id "${op.group.id}" already exists`
          );
        }
        const position = Math.min(Math.max(op.position ?? groups.length, 0), groups.length);
        groups.splice(position, 0, structuredClone(op.group));
        model.groups = groups;
        touchedBy.set(model.id, opIndex);
        return;
      }
      case "updateGroup": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        const group = model.groups?.find((candidate) => candidate.id === op.groupId);
        if (!group) {
          return fail(
            `models.${model.apiId}.groups.${op.groupId}`,
            `Group "${op.groupId}" not found`
          );
        }
        assignPatch(group, op.patch);
        touchedBy.set(model.id, opIndex);
        return;
      }
      case "deleteGroup": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        const groups = model.groups ?? [];
        const index = groups.findIndex((candidate) => candidate.id === op.groupId);
        if (index === -1) {
          return fail(
            `models.${model.apiId}.groups.${op.groupId}`,
            `Group "${op.groupId}" not found`
          );
        }
        groups.splice(index, 1);
        if (groups.length === 0) delete model.groups;
        for (const field of model.fields) {
          if (field.groupId === op.groupId) delete field.groupId;
        }
        touchedBy.set(model.id, opIndex);
        return;
      }
      case "reorderGroups": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        const byId = new Map((model.groups ?? []).map((group) => [group.id, group]));
        const listed = new Set(op.groupIds);
        if (listed.size !== op.groupIds.length || listed.size !== byId.size || op.groupIds.some((id) => !byId.has(id))) {
          return fail(
            `models.${model.apiId}.groups`,
            `reorderGroups must list exactly the current group ids of "${model.apiId}"`
          );
        }
        if (byId.size > 0) model.groups = op.groupIds.map((id) => byId.get(id));
        touchedBy.set(model.id, opIndex);
        return;
      }
      case "createEnumeration": {
        if (next.enumerations.some((enumeration) => enumeration.id === op.enumeration.id)) {
          return fail(
            `enumerations.${op.enumeration.apiId}`,
            `Enumeration id "${op.enumeration.id}" already exists`
          );
        }
        next.enumerations.push(structuredClone(op.enumeration));
        touchedBy.set(op.enumeration.id, opIndex);
        return;
      }
      case "updateEnumeration": {
        const enumeration = next.enumerations.find(
          (candidate) => candidate.id === op.enumerationId
        );
        if (!enumeration) {
          return fail(
            `enumerations.${op.enumerationId}`,
            `Enumeration "${op.enumerationId}" not found`
          );
        }
        const renamed = new Map(
          (op.patch.values ?? []).flatMap((value) => {
            const before = enumeration.values.find((old) => old.id === value.id);
            return before && before.apiId !== value.apiId ? [[before.apiId, value.apiId]] : [];
          })
        );
        assignPatch(enumeration, op.patch);
        renameConditionValues(next, enumeration.id, renamed);
        touchedBy.set(enumeration.id, opIndex);
        return;
      }
      case "deleteEnumeration": {
        const index = next.enumerations.findIndex((candidate) => candidate.id === op.enumerationId);
        const enumeration = next.enumerations[index];
        if (!enumeration) {
          return fail(
            `enumerations.${op.enumerationId}`,
            `Enumeration "${op.enumerationId}" not found`
          );
        }
        next.enumerations.splice(index, 1);
        deletedEnumerations.set(enumeration.id, { opIndex, apiId: enumeration.apiId });
        return;
      }
      case "createTaxonomy": {
        const taxonomies = next.taxonomies ?? [];
        if (taxonomies.some((taxonomy) => taxonomy.id === op.taxonomy.id)) {
          return fail(
            `taxonomies.${op.taxonomy.apiId}`,
            `Taxonomy id "${op.taxonomy.id}" already exists`
          );
        }
        taxonomies.push(structuredClone(op.taxonomy));
        next.taxonomies = taxonomies;
        touchedBy.set(op.taxonomy.id, opIndex);
        return;
      }
      case "updateTaxonomy": {
        const taxonomy = next.taxonomies?.find((candidate) => candidate.id === op.taxonomyId);
        if (!taxonomy) {
          return fail(`taxonomies.${op.taxonomyId}`, `Taxonomy "${op.taxonomyId}" not found`);
        }
        assignPatch(taxonomy, op.patch);
        touchedBy.set(taxonomy.id, opIndex);
        return;
      }
      case "deleteTaxonomy": {
        const taxonomies = next.taxonomies ?? [];
        const index = taxonomies.findIndex((candidate) => candidate.id === op.taxonomyId);
        const taxonomy = taxonomies[index];
        if (!taxonomy) {
          return fail(`taxonomies.${op.taxonomyId}`, `Taxonomy "${op.taxonomyId}" not found`);
        }
        taxonomies.splice(index, 1);
        if (taxonomies.length === 0) delete next.taxonomies;
        deletedTaxonomies.set(taxonomy.id, { opIndex, apiId: taxonomy.apiId });
        return;
      }
    }
  };
  for (const [opIndex, op] of ops.entries()) applyOp(op, opIndex);
  return { next, issues, touchedBy, deletedModels, deletedEnumerations, deletedTaxonomies };
}
function dropInverses(next, touchedBy, opIndex, gone) {
  for (const holder of next.models) {
    const kept = holder.fields.filter((field) => {
      const inverseOf = field.type === "reference" ? field.config?.inverseOf : void 0;
      return !inverseOf || !gone(inverseOf, holder);
    });
    if (kept.length === holder.fields.length) continue;
    holder.fields = kept;
    touchedBy.set(holder.id, opIndex);
  }
}
function checkInvariants(snapshot, touchedBy = /* @__PURE__ */ new Map(), deletedModels = /* @__PURE__ */ new Map(), deletedEnumerations = /* @__PURE__ */ new Map(), deletedTaxonomies = /* @__PURE__ */ new Map()) {
  const issues = [];
  const modelsById = new Map(snapshot.models.map((model) => [model.id, model]));
  const enumerationsById = new Map(snapshot.enumerations.map((e) => [e.id, e]));
  const taxonomiesById = new Map((snapshot.taxonomies ?? []).map((t) => [t.id, t]));
  issues.push(...checkTaxonomies(snapshot.taxonomies ?? [], touchedBy));
  const typeNames = /* @__PURE__ */ new Map();
  const claimTypeName = (name, owner, opIndex, path) => {
    if (!API_ID_PATTERN.test(name)) {
      issues.push({ opIndex, path, message: invalidApiId(name) });
      return;
    }
    if (RESERVED_MODEL_API_IDS.includes(name)) {
      issues.push({ opIndex, path, message: `"${name}" is a reserved type name` });
      return;
    }
    const previous = typeNames.get(name);
    if (previous !== void 0 && previous !== owner) {
      issues.push({ opIndex, path, message: `Duplicate type name "${name}"` });
      return;
    }
    typeNames.set(name, owner);
  };
  for (const enumeration of snapshot.enumerations) {
    const opIndex = touchedBy.get(enumeration.id) ?? -1;
    const path = `enumerations.${enumeration.apiId}`;
    claimTypeName(enumeration.apiId, enumeration.id, opIndex, path);
    if (!enumeration.displayName.trim()) {
      issues.push({
        opIndex,
        path,
        message: `Enumeration "${enumeration.apiId}" needs a display name`
      });
    }
    issues.push(...checkEnumeration(enumeration, opIndex, path));
  }
  for (const model of snapshot.models) {
    const opIndex = touchedBy.get(model.id) ?? -1;
    const path = `models.${model.apiId}`;
    claimTypeName(model.apiId, model.id, opIndex, path);
    if (!model.displayName.trim()) {
      issues.push({ opIndex, path, message: `"${model.apiId}" needs a display name` });
    }
    if (model.pluralApiId === model.apiId) {
      issues.push({
        opIndex,
        path,
        message: `pluralApiId must differ from apiId "${model.apiId}"`
      });
    } else {
      claimTypeName(model.pluralApiId, model.id, opIndex, `${path}.pluralApiId`);
    }
    issues.push(
      ...checkModel(
        model,
        modelsById,
        enumerationsById,
        deletedModels,
        deletedEnumerations,
        opIndex,
        { byId: taxonomiesById, deleted: deletedTaxonomies }
      )
    );
    for (const field of model.fields) {
      for (const message of fieldSettingProblems(model, snapshot, field)) {
        issues.push({ opIndex, path: `${path}.fields.${field.apiId}`, message });
      }
    }
  }
  issues.push(...checkComponentCycles(snapshot, touchedBy));
  return issues;
}
function checkEnumeration(enumeration, opIndex, path) {
  const issues = [];
  if (enumeration.values.length === 0) {
    issues.push({
      opIndex,
      path,
      message: `Enumeration "${enumeration.apiId}" needs at least one value`
    });
  }
  const ids = /* @__PURE__ */ new Set();
  const apiIds = /* @__PURE__ */ new Set();
  for (const value of enumeration.values) {
    const valuePath = `${path}.values.${value.apiId}`;
    if (!API_ID_PATTERN.test(value.apiId)) {
      issues.push({ opIndex, path: valuePath, message: invalidApiId(value.apiId) });
    }
    if (!value.displayName.trim()) {
      issues.push({
        opIndex,
        path: valuePath,
        message: `Value "${value.apiId}" needs a display name`
      });
    }
    if (ids.has(value.id)) {
      issues.push({ opIndex, path: valuePath, message: `Duplicate value id "${value.id}"` });
    }
    if (apiIds.has(value.apiId)) {
      issues.push({ opIndex, path: valuePath, message: `Duplicate value apiId "${value.apiId}"` });
    }
    ids.add(value.id);
    apiIds.add(value.apiId);
  }
  return issues;
}
function checkModel(model, modelsById, enumerationsById, deletedModels, deletedEnumerations, opIndex, taxonomies) {
  const issues = [];
  const modelPath = `models.${model.apiId}`;
  const push = (path, message, at = opIndex) => issues.push({ opIndex: at, path, message });
  if (model.fields.length > MAX_FIELDS_PER_MODEL) {
    push(modelPath, `A model can have at most ${MAX_FIELDS_PER_MODEL} fields`);
  }
  const filterableCount = model.fields.filter((field) => field.filterable).length;
  if (filterableCount > MAX_FILTERABLE_FIELDS_PER_MODEL) {
    push(
      modelPath,
      `A model can have at most ${MAX_FILTERABLE_FIELDS_PER_MODEL} filterable fields (has ${filterableCount})`
    );
  }
  const fieldIds = /* @__PURE__ */ new Set();
  const fieldApiIds = /* @__PURE__ */ new Set();
  const fieldsById = new Map(model.fields.map((field) => [field.id, field]));
  const groupIds = /* @__PURE__ */ new Set();
  const groupApiIds = /* @__PURE__ */ new Set();
  for (const group of model.groups ?? []) {
    const path = `${modelPath}.groups.${group.apiId}`;
    if (!API_ID_PATTERN.test(group.apiId)) push(path, invalidApiId(group.apiId));
    if (groupApiIds.has(group.apiId)) push(path, `Duplicate group apiId "${group.apiId}"`);
    if (groupIds.has(group.id)) push(path, `Duplicate group id "${group.id}"`);
    groupApiIds.add(group.apiId);
    groupIds.add(group.id);
  }
  for (const field of model.fields) {
    const path = `${modelPath}.fields.${field.apiId}`;
    if (!API_ID_PATTERN.test(field.apiId)) push(path, invalidApiId(field.apiId));
    else if (RESERVED_FIELD_API_IDS.includes(field.apiId)) {
      push(path, `"${field.apiId}" is a reserved field name`);
    }
    if (fieldApiIds.has(field.apiId)) push(path, `Duplicate field apiId "${field.apiId}"`);
    if (fieldIds.has(field.id)) push(path, `Duplicate field id "${field.id}"`);
    if (!field.displayName.trim()) push(path, `Field "${field.apiId}" needs a display name`);
    const pattern = field.validations?.pattern;
    if (pattern) {
      try {
        new RegExp(pattern.regex, pattern.flags);
      } catch (error) {
        const detail = error.message.replace(/^Invalid regular expression: /, "");
        push(path, `The pattern of "${field.apiId}" isn't a valid regular expression: ${detail}`);
      }
    }
    fieldApiIds.add(field.apiId);
    fieldIds.add(field.id);
    if (field.groupId !== void 0 && !groupIds.has(field.groupId)) {
      push(path, `Group "${field.groupId}" doesn't exist in "${model.apiId}"`);
    }
    if (field.filterable && !INDEXABLE_TYPES[field.type] && !GEO_INDEXABLE_TYPES[field.type]) {
      push(path, `Fields of type ${field.type} can't be filterable`);
    }
    if (field.unique) {
      if (!UNIQUE_CAPABLE_TYPES[field.type])
        push(path, `Fields of type ${field.type} can't be unique`);
      if (field.list) push(path, "A list field can't be unique");
      if (!field.filterable) push(path, "A unique field must also be filterable");
    }
    if (field.searchable && !SEARCHABLE_TYPES[field.type]) {
      push(path, `Fields of type ${field.type} can't be searchable`);
    }
    if (field.localized && NON_LOCALIZABLE_TYPES[field.type]) {
      push(path, `Fields of type ${field.type} can't be localized`);
    }
    const config = field.config ?? {};
    if (field.type === "reference" || field.type === "richText") {
      const allowed = config.allowedModelIds ?? [];
      if (allowed.length === 0 && field.type === "reference") {
        push(path, "A reference field needs at least one allowed model");
      }
      for (const targetId of allowed) {
        const target = modelsById.get(targetId);
        const deleted = deletedModels.get(targetId);
        if (deleted) {
          push(
            path,
            `Can't delete model "${deleted.apiId}": field "${model.apiId}.${field.apiId}" still references it`,
            deleted.opIndex
          );
        } else if (!target) push(path, `Allowed model "${targetId}" doesn't exist`);
        else if (target.kind === "component") {
          push(
            path,
            field.type === "reference" ? `A reference can't target component "${target.apiId}"; use a component field` : `Rich text can't embed component "${target.apiId}"; embed entries of models`
          );
        }
      }
    }
    if (field.type === "component" || field.type === "richText") {
      const allowed = config.allowedComponentIds ?? [];
      if (allowed.length === 0 && field.type === "component")
        push(path, "A component field needs at least one allowed component");
      for (const targetId of allowed) {
        const target = modelsById.get(targetId);
        const deleted = deletedModels.get(targetId);
        if (deleted) {
          push(
            path,
            `Can't delete component "${deleted.apiId}": field "${model.apiId}.${field.apiId}" still uses it`,
            deleted.opIndex
          );
        } else if (!target) push(path, `Allowed component "${targetId}" doesn't exist`);
        else if (target.kind !== "component") {
          push(
            path,
            field.type === "component" ? `"${target.apiId}" is a ${target.kind}, not a component; use a reference field` : `Rich text can't embed "${target.apiId}" as a component: it's a ${target.kind}`
          );
        }
      }
    }
    if (field.type === "enum") {
      const enumerationId = config.enumerationId;
      const deleted = enumerationId ? deletedEnumerations.get(enumerationId) : void 0;
      if (!enumerationId) push(path, "An enum field needs an enumeration");
      else if (deleted) {
        push(
          path,
          `Can't delete enumeration "${deleted.apiId}": field "${model.apiId}.${field.apiId}" still uses it`,
          deleted.opIndex
        );
      } else if (!enumerationsById.has(enumerationId)) {
        push(path, `Enumeration "${enumerationId}" doesn't exist`);
      }
    }
    if (field.type === "slug" && config.slugSourceFieldId !== void 0) {
      const source = fieldsById.get(config.slugSourceFieldId);
      if (source?.type !== "string") {
        push(path, "The slug source must be a string field of the same model");
      }
    }
    for (const problem of inverseFieldProblems(model, field, modelsById, deletedModels)) {
      push(path, problem);
    }
    for (const problem of remoteFieldProblems(model, field)) push(path, problem);
    if (config.allowAssetEmbeds !== void 0 && field.type !== "richText") {
      push(path, "Only rich text fields can embed assets");
    }
    if (config.allowedMimeTypes !== void 0) {
      if (field.type !== "asset" && !(field.type === "richText" && config.allowAssetEmbeds)) {
        push(
          path,
          "Only asset fields and rich text fields embedding assets have allowed file types"
        );
      }
      for (const pattern2 of config.allowedMimeTypes) {
        if (!MIME_PATTERN.test(pattern2)) {
          push(path, `"${pattern2}" isn't a MIME type like image/png or image/*`);
        }
      }
    }
    if (field.type === "taxonomy") {
      const taxonomyId = config.taxonomyId;
      const deleted = taxonomyId ? taxonomies.deleted.get(taxonomyId) : void 0;
      if (!field.filterable) push(path, "A taxonomy field must be filterable");
      if (!taxonomyId) push(path, "A taxonomy field needs a taxonomy");
      else if (deleted) {
        push(
          path,
          `Can't delete taxonomy "${deleted.apiId}": field "${model.apiId}.${field.apiId}" still uses it`,
          deleted.opIndex
        );
      } else if (!taxonomies.byId.has(taxonomyId)) {
        push(path, `Taxonomy "${taxonomyId}" doesn't exist`);
      }
    } else if (config.taxonomyId !== void 0 || config.leafOnly !== void 0 || config.rootTermId !== void 0) {
      push(path, "Only taxonomy fields have a taxonomy, leaf-only or subtree setting");
    }
    if (config.stega !== void 0 && !["string", "text", "markdown"].includes(field.type)) {
      push(path, "Only string, text and markdown fields have a stega setting");
    }
    if (model.hierarchical && HIERARCHY_FIELD_API_IDS.includes(field.apiId)) {
      push(path, `"${field.apiId}" is reserved in hierarchical models`);
    }
    if (model.variants && VARIANT_FIELD_API_IDS.includes(field.apiId)) {
      push(path, `"${field.apiId}" is reserved in models with variants`);
    }
    if (field.variant) {
      if (!model.variants) {
        push(path, `Turn on variants for "${model.apiId}" before marking fields as variant fields`);
      }
      if (!VARIANT_CAPABLE_TYPES[field.type]) {
        push(path, `Fields of type ${field.type} can't vary by variant`);
      }
      if (field.unique) push(path, "A unique field can't vary by variant");
    }
  }
  if (model.hierarchical && model.kind !== "model") {
    push(modelPath, `A ${model.kind} can't be hierarchical; only models with many entries can`);
  }
  if (model.variants && model.kind === "component") {
    push(modelPath, "A component can't have variants; the models that use it can");
  }
  for (const issue of checkFieldConditions(model, enumerationsById, modelPath)) {
    push(issue.path, issue.message);
  }
  if (model.titleFieldId !== void 0) {
    const title = fieldsById.get(model.titleFieldId);
    if (title?.type !== "string" || title.list) {
      push(modelPath, "The title field must be a single (non-list) string field of the same model");
    }
  }
  return issues;
}
function checkComponentCycles(snapshot, touchedBy) {
  const components = new Map(
    snapshot.models.filter((model) => model.kind === "component").map((model) => [model.id, model])
  );
  const childrenOf = new Map(
    [...components.values()].map((model) => [
      model.id,
      model.fields.filter((field) => field.type === "component" || field.type === "richText").flatMap((field) => field.config?.allowedComponentIds ?? []).filter((id) => components.has(id))
    ])
  );
  const issues = [];
  const reported = /* @__PURE__ */ new Set();
  for (const start of components.values()) {
    const stack = [{ id: start.id, path: [start.apiId] }];
    const visited = /* @__PURE__ */ new Set();
    while (stack.length > 0) {
      const { id, path } = stack.pop();
      for (const childId of childrenOf.get(id) ?? []) {
        const child = components.get(childId);
        if (childId === start.id) {
          if (!reported.has(start.id)) {
            reported.add(start.id);
            issues.push({
              opIndex: touchedBy.get(start.id) ?? -1,
              path: `models.${start.apiId}`,
              message: `Component "${start.apiId}" contains itself (${[...path, child.apiId].join(" \u2192 ")})`
            });
          }
        } else if (!visited.has(childId)) {
          visited.add(childId);
          stack.push({ id: childId, path: [...path, child.apiId] });
        }
      }
    }
  }
  return issues;
}
function checkTaxonomies(taxonomies, touchedBy) {
  const issues = [];
  const ids = /* @__PURE__ */ new Set();
  const apiIds = /* @__PURE__ */ new Set();
  for (const taxonomy of taxonomies) {
    const opIndex = touchedBy.get(taxonomy.id) ?? -1;
    const path = `taxonomies.${taxonomy.apiId}`;
    if (!API_ID_PATTERN.test(taxonomy.apiId)) {
      issues.push({ opIndex, path, message: invalidApiId(taxonomy.apiId) });
    }
    if (apiIds.has(taxonomy.apiId)) {
      issues.push({ opIndex, path, message: `Duplicate taxonomy apiId "${taxonomy.apiId}"` });
    }
    if (ids.has(taxonomy.id)) {
      issues.push({ opIndex, path, message: `Duplicate taxonomy id "${taxonomy.id}"` });
    }
    ids.add(taxonomy.id);
    apiIds.add(taxonomy.apiId);
  }
  return issues;
}
function isDestructiveOp(op, before) {
  switch (op.op) {
    case "deleteModel":
    case "deleteField":
    case "deleteEnumeration":
    case "deleteTaxonomy":
      return true;
    case "updateEnumeration": {
      if (!op.patch.values) return false;
      const enumeration = before.enumerations.find((e) => e.id === op.enumerationId);
      const kept = new Set(op.patch.values.map((value) => value.id));
      return enumeration?.values.some((value) => !kept.has(value.id)) ?? false;
    }
    case "updateModel": {
      const model = before.models.find((candidate) => candidate.id === op.modelId);
      if (!model) return false;
      const changesKind = op.patch.kind !== void 0 && op.patch.kind !== model.kind;
      const dropsHierarchy = model.hierarchical === true && op.patch.hierarchical !== void 0 && op.patch.hierarchical !== true;
      const dropsVariants = model.variants === true && op.patch.variants !== void 0 && op.patch.variants !== true;
      return changesKind || dropsHierarchy || dropsVariants;
    }
    case "updateField": {
      const field = before.models.find((model) => model.id === op.modelId)?.fields.find((candidate) => candidate.id === op.fieldId);
      if (!field) return false;
      const togglesLocalized = op.patch.localized !== void 0 && op.patch.localized !== field.localized;
      const collapsesList = op.patch.list === false && field.list;
      const dropsVariantValues = field.variant === true && op.patch.variant !== void 0 && op.patch.variant !== true;
      const allowed = op.patch.config === void 0 ? null : op.patch.config?.allowedModelIds ?? [];
      const dropsInverse = allowed !== null && before.models.some(
        (holder) => !allowed.includes(holder.id) && holder.fields.some(
          (other) => other.config?.inverseOf?.modelId === op.modelId && other.config.inverseOf.fieldId === op.fieldId
        )
      );
      return togglesLocalized || collapsesList || dropsVariantValues || dropsInverse;
    }
    default:
      return false;
  }
}
function assignPatch(target, patch) {
  const record = target;
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete record[key];
    else if (value !== void 0) record[key] = value;
  }
}
function invalidApiId(apiId) {
  return `Invalid apiId "${apiId}": it must start with a letter and contain only letters, digits and underscores (max 64)`;
}

// ../core/src/diff.ts
var ENUMERATION_PATCH_KEYS = ["apiId", "displayName", "values"];
var MODEL_PATCH_KEYS = [
  "apiId",
  "kind",
  "pluralApiId",
  "displayName",
  "description",
  "titleFieldId",
  "hierarchical",
  "variants"
];
var FIELD_PATCH_KEYS = [
  "apiId",
  "displayName",
  "description",
  "placeholder",
  "aiInstructions",
  "deprecated",
  "deprecationReason",
  "list",
  "required",
  "unique",
  "localized",
  "visibility",
  "filterable",
  "searchable",
  "initialValue",
  "validations",
  "config",
  "groupId",
  "variant"
];
var GROUP_PATCH_KEYS = ["apiId", "displayName", "kind", "description", "collapsed"];
var TAXONOMY_PATCH_KEYS = ["apiId", "displayName", "description"];
function diffSchemas(from, to) {
  const ops = [];
  let state = structuredClone(from);
  const emit = (op) => {
    ops.push(op);
    state = applyOpsUnchecked(state, [op]).next;
  };
  for (const target of to.enumerations) {
    const current = state.enumerations.find((enumeration) => enumeration.id === target.id);
    if (!current) {
      emit({ op: "createEnumeration", enumeration: target });
      continue;
    }
    const patch = patchOf(current, target, ENUMERATION_PATCH_KEYS);
    if (patch) {
      emit({ op: "updateEnumeration", enumerationId: target.id, patch });
    }
  }
  for (const target of to.taxonomies ?? []) {
    const current = state.taxonomies?.find((taxonomy) => taxonomy.id === target.id);
    if (!current) {
      emit({ op: "createTaxonomy", taxonomy: target });
      continue;
    }
    const patch = patchOf(current, target, TAXONOMY_PATCH_KEYS);
    if (patch) emit({ op: "updateTaxonomy", taxonomyId: target.id, patch });
  }
  const existingModelIds = new Set(from.models.map((model) => model.id));
  for (const target of to.models) {
    if (!existingModelIds.has(target.id)) emit({ op: "createModel", model: target });
  }
  for (const target of to.models) {
    if (!existingModelIds.has(target.id)) continue;
    const current = () => state.models.find((model) => model.id === target.id);
    const targetFields = new Map(target.fields.map((field) => [field.id, field]));
    const modelId = target.id;
    for (const group of target.groups ?? []) {
      const existing = current().groups?.find((candidate) => candidate.id === group.id);
      if (!existing) {
        emit({ op: "createGroup", modelId, group });
        continue;
      }
      const patch2 = patchOf(existing, group, GROUP_PATCH_KEYS);
      if (patch2)
        emit({ op: "updateGroup", modelId, groupId: group.id, patch: patch2 });
    }
    for (const group of current().groups ?? []) {
      if (!target.groups?.some((candidate) => candidate.id === group.id)) {
        emit({ op: "deleteGroup", modelId, groupId: group.id });
      }
    }
    const groupIds = (target.groups ?? []).map((group) => group.id);
    if (!isDeepEqual(
      (current().groups ?? []).map((group) => group.id),
      groupIds
    )) {
      emit({ op: "reorderGroups", modelId, groupIds });
    }
    for (const field of current().fields) {
      const targetField = targetFields.get(field.id);
      if (targetField && (targetField.type !== field.type || !isDeepEqual(targetField.config?.inverseOf, field.config?.inverseOf))) {
        emit({ op: "deleteField", modelId, fieldId: field.id });
        emit({ op: "addField", modelId, field: targetField });
      }
    }
    for (const field of target.fields) {
      if (!current().fields.some((candidate) => candidate.id === field.id)) {
        emit({ op: "addField", modelId, field });
      }
    }
    for (const field of current().fields) {
      if (!targetFields.has(field.id)) emit({ op: "deleteField", modelId, fieldId: field.id });
    }
    for (const targetField of target.fields) {
      const field = current().fields.find((candidate) => candidate.id === targetField.id);
      const patch2 = field && patchOf(withoutNullInitial(field), withoutNullInitial(targetField), FIELD_PATCH_KEYS);
      if (patch2) {
        emit({ op: "updateField", modelId, fieldId: targetField.id, patch: patch2 });
      }
    }
    const fieldIds = target.fields.map((field) => field.id);
    if (!isDeepEqual(
      current().fields.map((field) => field.id),
      fieldIds
    )) {
      emit({ op: "reorderFields", modelId, fieldIds });
    }
    const patch = patchOf(current(), target, MODEL_PATCH_KEYS);
    if (patch) emit({ op: "updateModel", modelId, patch });
  }
  const targetModelIds = new Set(to.models.map((model) => model.id));
  for (const model of from.models) {
    if (!targetModelIds.has(model.id)) emit({ op: "deleteModel", modelId: model.id });
  }
  const targetEnumerationIds = new Set(to.enumerations.map((enumeration) => enumeration.id));
  for (const enumeration of from.enumerations) {
    if (!targetEnumerationIds.has(enumeration.id)) {
      emit({ op: "deleteEnumeration", enumerationId: enumeration.id });
    }
  }
  const targetTaxonomyIds = new Set((to.taxonomies ?? []).map((taxonomy) => taxonomy.id));
  for (const taxonomy of from.taxonomies ?? []) {
    if (!targetTaxonomyIds.has(taxonomy.id)) {
      emit({ op: "deleteTaxonomy", taxonomyId: taxonomy.id });
    }
  }
  return ops;
}
function withoutNullInitial(field) {
  if (field.initialValue !== null) return field;
  const { initialValue: _none, ...rest } = field;
  return rest;
}
function patchOf(from, to, keys) {
  const patch = {};
  for (const key of keys) {
    if (!isDeepEqual(from[key], to[key])) patch[key] = to[key] === void 0 ? null : to[key];
  }
  return Object.keys(patch).length > 0 ? patch : void 0;
}
function isDeepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => isDeepEqual(item, b[index]));
  }
  const aRecord = a;
  const bRecord = b;
  const keys = /* @__PURE__ */ new Set([...Object.keys(aRecord), ...Object.keys(bRecord)]);
  for (const key of keys) {
    if (!isDeepEqual(aRecord[key], bRecord[key])) return false;
  }
  return true;
}

// ../core/src/naming.ts
function pluralize(apiId) {
  if (/[^aeiou]y$/i.test(apiId)) return `${apiId.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)$/i.test(apiId)) return `${apiId}es`;
  return `${apiId}s`;
}
function humanizeApiId(apiId) {
  const spaced = apiId.replace(/_+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").trim().toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

// ../core/src/schemaConfig.ts
function resolveCondition(input, fieldId, path) {
  const [match, rules] = "all" in input ? ["all", input.all] : "any" in input ? ["any", input.any] : ["all", [input]];
  return {
    match,
    rules: rules.map((rule) => ({
      fieldId: fieldId(rule.field, path),
      op: rule.op,
      ...rule.value !== void 0 ? { value: rule.value } : {}
    }))
  };
}
var defineModel = (model) => model;
var defineField = (field) => field;
var defineGroup = (group) => group;
var defineEnumeration = (enumeration) => enumeration;
var defineTaxonomy = (taxonomy) => taxonomy;
var ConfigError = class extends Error {
  constructor(path, message) {
    super(`${path}: ${message}`);
    this.path = path;
  }
};
function assertUnique(items, path) {
  const seen = /* @__PURE__ */ new Set();
  for (const item of items) {
    for (const key of [`apiId "${item.apiId}"`, ...item.id ? [`id "${item.id}"`] : []]) {
      if (seen.has(key)) throw new ConfigError(path, `${key} appears more than once`);
      seen.add(key);
    }
  }
}
function idFor(input, current, prefix) {
  return input.id ?? current.find((item) => item.apiId === input.apiId)?.id ?? newId(prefix);
}
function withKept(declared, live) {
  const result = [...declared];
  const ids = new Set(declared.map((item) => item.id));
  live.forEach((item, index) => {
    if (ids.has(item.id)) return;
    const previous = live[index - 1]?.id;
    result.splice(result.findIndex((candidate) => candidate.id === previous) + 1, 0, item);
  });
  return result;
}
function resolveConfig(config, current, options = {}) {
  const keep = options.keepUndeclared === true;
  const where = keep ? "the config or the schema" : "the config";
  assertUnique(config.models, "models");
  assertUnique(config.enumerations ?? [], "enumerations");
  assertUnique(config.taxonomies ?? [], "taxonomies");
  for (const model of config.models) {
    assertUnique(model.fields, `${model.apiId}.fields`);
    assertUnique(model.groups ?? [], `${model.apiId}.groups`);
  }
  for (const enumeration of config.enumerations ?? []) {
    assertUnique(
      enumeration.values.map((value) => typeof value === "string" ? { apiId: value } : value),
      `${enumeration.apiId}.values`
    );
  }
  const declaredEnumerations = (config.enumerations ?? []).map((input) => {
    const id = idFor(input, current.enumerations, "enm");
    const live = current.enumerations.find((enumeration) => enumeration.id === id)?.values ?? [];
    const values = input.values.map((value) => {
      const valueInput = typeof value === "string" ? { apiId: value } : value;
      return {
        id: idFor(valueInput, live, "val"),
        apiId: valueInput.apiId,
        displayName: valueInput.displayName ?? valueInput.apiId
      };
    });
    return {
      id,
      apiId: input.apiId,
      displayName: input.displayName ?? humanizeApiId(input.apiId),
      values: keep ? withKept(values, live) : values
    };
  });
  const enumerations = keep ? withKept(declaredEnumerations, current.enumerations) : declaredEnumerations;
  const withIds = config.models.map((input) => ({
    input,
    id: idFor(input, current.models, "mdl")
  }));
  const keptModels = keep ? current.models.filter((model) => !withIds.some((candidate) => candidate.id === model.id)) : [];
  const modelId = (apiId, path) => {
    const id = withIds.find((candidate) => candidate.input.apiId === apiId)?.id ?? keptModels.find((model) => model.apiId === apiId)?.id;
    if (!id) throw new ConfigError(path, `no model "${apiId}" in ${where}`);
    return id;
  };
  const enumerationId = (apiId, path) => {
    const enumeration = enumerations.find((candidate) => candidate.apiId === apiId);
    if (!enumeration) throw new ConfigError(path, `no enumeration "${apiId}" in ${where}`);
    return enumeration.id;
  };
  const declaredTaxonomies = (config.taxonomies ?? []).map((input) => ({
    id: idFor(input, current.taxonomies ?? [], "tax"),
    apiId: input.apiId,
    displayName: input.displayName ?? humanizeApiId(input.apiId),
    ...input.description !== void 0 ? { description: input.description } : {}
  }));
  const taxonomies = keep ? withKept(declaredTaxonomies, current.taxonomies ?? []) : declaredTaxonomies;
  const taxonomyId = (apiId, path) => {
    const taxonomy = taxonomies.find((candidate) => candidate.apiId === apiId);
    if (!taxonomy) throw new ConfigError(path, `no taxonomy "${apiId}" in ${where}`);
    return taxonomy.id;
  };
  const declaredModels = withIds.map(({ input, id }) => {
    const liveModel = current.models.find((model) => model.id === id);
    const live = liveModel?.fields ?? [];
    const inputs = input.fields.map((field) => ({ field, id: idFor(field, live, "fld") }));
    const declaredGroups = (input.groups ?? []).map((group) => ({
      id: idFor(group, liveModel?.groups ?? [], "grp"),
      apiId: group.apiId,
      displayName: group.displayName ?? humanizeApiId(group.apiId),
      kind: group.kind,
      ...group.description !== void 0 ? { description: group.description } : {},
      ...group.collapsed !== void 0 ? { collapsed: group.collapsed } : {}
    }));
    const groups = keep ? withKept(declaredGroups, liveModel?.groups ?? []) : declaredGroups;
    const keptFields = keep ? live.filter((field) => !inputs.some((candidate) => candidate.id === field.id)) : [];
    const fieldId = (apiId, path) => {
      const id2 = inputs.find((candidate) => candidate.field.apiId === apiId)?.id ?? keptFields.find((field) => field.apiId === apiId)?.id;
      if (!id2) throw new ConfigError(path, `no field "${apiId}" in ${input.apiId}`);
      return id2;
    };
    const groupId = (apiId, path) => {
      const found = groups.find((group) => group.apiId === apiId);
      if (!found) throw new ConfigError(path, `no group "${apiId}" in ${input.apiId}`);
      return found.id;
    };
    const declaredFields = inputs.map(({ field, id: fieldIdOf }) => {
      const path = `${input.apiId}.${field.apiId}`;
      const config2 = {
        ...field.models ? { allowedModelIds: field.models.map((m) => modelId(m, path)) } : {},
        ...field.components ? { allowedComponentIds: field.components.map((c) => modelId(c, path)) } : {},
        ...field.enumeration ? { enumerationId: enumerationId(field.enumeration, path) } : {},
        ...field.taxonomy ? { taxonomyId: taxonomyId(field.taxonomy, path) } : {},
        ...field.leafOnly ? { leafOnly: true } : {},
        ...field.rootTerm ? { rootTermId: field.rootTerm } : {},
        ...field.stega === void 0 ? {} : { stega: field.stega },
        ...field.slugSource ? { slugSourceFieldId: fieldId(field.slugSource, path) } : {},
        ...field.showWhen ? { showWhen: resolveCondition(field.showWhen, fieldId, `${path}.showWhen`) } : {},
        ...field.requiredWhen ? { requiredWhen: resolveCondition(field.requiredWhen, fieldId, `${path}.requiredWhen`) } : {},
        ...field.mimeTypes ? { allowedMimeTypes: field.mimeTypes } : {},
        ...field.assetEmbeds ? { allowAssetEmbeds: true } : {},
        ...field.remoteSource ? { remoteSourceId: field.remoteSource } : {},
        ...field.remoteType ? { remoteType: field.remoteType } : {},
        ...field.remoteRequest ? { remoteRequest: field.remoteRequest } : {},
        ...field.jsonSchema !== void 0 ? {
          jsonSchema: jsonSchemaText(
            field.jsonSchema,
            live.find((f) => f.id === fieldIdOf)
          )
        } : {},
        ...field.codeLanguage ? { codeLanguage: field.codeLanguage } : {},
        ...field.assetRules ? { assetRules: field.assetRules } : {}
      };
      return {
        id: fieldIdOf,
        apiId: field.apiId,
        displayName: field.displayName ?? humanizeApiId(field.apiId),
        ...field.description !== void 0 ? { description: field.description } : {},
        ...field.placeholder !== void 0 ? { placeholder: field.placeholder } : {},
        ...field.aiInstructions !== void 0 ? { aiInstructions: field.aiInstructions } : {},
        ...field.deprecated ? { deprecated: true } : {},
        ...field.deprecationReason !== void 0 ? { deprecationReason: field.deprecationReason } : {},
        type: field.type,
        list: field.list ?? false,
        required: field.required ?? false,
        unique: field.unique ?? false,
        localized: field.localized ?? false,
        visibility: field.visibility ?? "readWrite",
        filterable: field.filterable ?? false,
        searchable: field.searchable ?? false,
        ...field.initialValue !== void 0 ? { initialValue: field.initialValue } : {},
        ...field.validations ? { validations: field.validations } : {},
        ...Object.keys(config2).length > 0 ? { config: config2 } : {},
        ...field.group !== void 0 ? { groupId: groupId(field.group, path) } : {},
        ...field.variant ? { variant: true } : {}
      };
    });
    const fields = keep ? withKept(declaredFields, live) : declaredFields;
    return {
      id,
      apiId: input.apiId,
      pluralApiId: input.pluralApiId ?? pluralize(input.apiId),
      displayName: input.displayName ?? humanizeApiId(input.apiId),
      ...input.description !== void 0 ? { description: input.description } : {},
      kind: input.kind ?? "model",
      ...input.hierarchical ? { hierarchical: true } : {},
      ...input.variants ? { variants: true } : {},
      fields,
      ...input.titleField ? { titleFieldId: fieldId(input.titleField, `${input.apiId}.titleField`) } : {},
      ...groups.length > 0 ? { groups } : {}
    };
  });
  const models = keep ? withKept(declaredModels, current.models) : declaredModels;
  const snapshot = { models, enumerations, ...taxonomies.length > 0 ? { taxonomies } : {} };
  for (const input of config.models) {
    const model = models.find((candidate) => candidate.apiId === input.apiId);
    for (const fieldInput of input.fields) {
      const def = model?.fields.find((candidate) => candidate.apiId === fieldInput.apiId);
      if (def && fieldInput.inverseOf !== void 0) {
        const path = `${input.apiId}.${fieldInput.apiId}.inverseOf`;
        const [ownerApiId, fieldApiId, ...rest] = fieldInput.inverseOf.split(".");
        const owner = models.find((candidate) => candidate.apiId === ownerApiId);
        const owning = owner?.fields.find((candidate) => candidate.apiId === fieldApiId);
        if (!owner || !owning || rest.length > 0) {
          throw new ConfigError(
            path,
            `no field "${fieldInput.inverseOf}" in the config; name the owning field as Model.field`
          );
        }
        def.config = {
          allowedModelIds: [owner.id],
          ...def.config,
          inverseOf: { modelId: owner.id, fieldId: owning.id }
        };
      }
      if (!model || !def || fieldInput.slugTemplate === void 0) continue;
      const resolved = slugTemplateFromApiIds(model, snapshot, fieldInput.slugTemplate);
      if ("problem" in resolved) {
        throw new ConfigError(`${input.apiId}.${fieldInput.apiId}.slugTemplate`, resolved.problem);
      }
      def.config = { ...def.config, slugTemplate: resolved.template };
    }
  }
  return snapshot;
}
function jsonSchemaText(schema, live) {
  const text = live?.config?.jsonSchema;
  return text !== void 0 && isDeepEqual(JSON.parse(text), schema) ? text : JSON.stringify(schema);
}
function migrationValuesOf(config, desired) {
  const values = {};
  for (const input of config.models) {
    const model = desired.models.find((candidate) => candidate.apiId === input.apiId);
    for (const fieldInput of input.fields) {
      const def = model?.fields.find((candidate) => candidate.apiId === fieldInput.apiId);
      if (def && fieldInput.migrationValue !== void 0) {
        values[def.id] = fieldInput.migrationValue;
      }
    }
  }
  return values;
}

// ../core/src/schemaPlan.ts
function planSchema(current, desired, migrationValues = {}) {
  const ops = diffSchemas(current, desired).map((op) => {
    if (op.op === "addField" && op.field.required) {
      const value = migrationValues[op.field.id];
      return value === void 0 ? op : { ...op, migrationValue: value };
    }
    if (op.op === "updateField" && op.patch.required === true) {
      const value = migrationValues[op.fieldId];
      return value === void 0 ? op : { ...op, migrationValue: value };
    }
    return op;
  });
  applyOps(current, ops);
  return { ops, destructive: ops.filter((op) => isDestructiveOp(op, current)) };
}

// src/http.ts
var DEFAULT_RETRIES = 3;
var DEFAULT_MAX_WAIT_MS = 6e4;
function retryDelay(response, attempt) {
  const header = response.headers.get("Retry-After")?.trim();
  if (header) {
    if (/^\d+$/.test(header)) return Number(header) * 1e3;
    const date2 = Date.parse(header);
    if (!Number.isNaN(date2)) return Math.max(0, date2 - Date.now());
  }
  return 1e3 * 2 ** attempt;
}
async function send(remote, path, init) {
  const fetchImpl = remote.fetch ?? fetch;
  const url = new URL(path, remote.url);
  const retries = remote.retry === false ? 0 : remote.retry?.retries ?? DEFAULT_RETRIES;
  const maxWaitMs = remote.retry === false ? 0 : remote.retry?.maxWaitMs ?? DEFAULT_MAX_WAIT_MS;
  for (let attempt = 0; ; attempt++) {
    const response = await fetchImpl(url, init);
    if (response.status !== 429 || attempt >= retries) return response;
    const wait = retryDelay(response, attempt);
    if (wait > maxWaitMs) return response;
    await response.body?.cancel();
    await new Promise((resolve2) => setTimeout(resolve2, wait));
  }
}
var ApiError = class extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.name = "ApiError";
  }
};
function errorOf(status, body, text) {
  const error = typeof body === "object" && body !== null && "error" in body ? body.error : void 0;
  if (typeof error === "object" && error !== null && "code" in error && "message" in error) {
    return new ApiError(
      status,
      String(error.code),
      String(error.message),
      "details" in error ? error.details : void 0
    );
  }
  return new ApiError(status, "HTTP_ERROR", `${status} ${text.slice(0, 200)}`);
}
async function call(remote, path, init = {}) {
  const response = await send(remote, path, {
    ...init,
    headers: {
      Authorization: `Bearer ${remote.token}`,
      "Content-Type": "application/json",
      ...init.headers
    }
  });
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = void 0;
  }
  if (!response.ok) throw errorOf(response.status, body, text);
  const value = body;
  return value;
}
var post = (remote, path, body) => call(remote, `/management/v1/${path}`, { method: "POST", body: JSON.stringify(body) });
async function fetchText(remote, path) {
  const response = await send(remote, path, {
    headers: { Authorization: `Bearer ${remote.token}` }
  });
  const text = await response.text();
  if (!response.ok) {
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = void 0;
    }
    throw errorOf(response.status, body, text);
  }
  return text;
}

// src/content.ts
function restPath(collection, id, action, query) {
  const segments = [collection, id, action].filter((segment) => segment !== void 0);
  const path = `/rest/v1/${segments.map(encodeURIComponent).join("/")}`;
  const search = query?.toString();
  return search ? `${path}?${search}` : path;
}
var list = (value) => typeof value === "string" ? value : value.join(",");
function readQuery(options = {}) {
  const query = new URLSearchParams();
  if (options.stage !== void 0) query.set("stage", options.stage);
  if (options.locale !== void 0) query.set("locale", list(options.locale));
  if (options.select !== void 0) query.set("select", list(options.select));
  if (options.populate !== void 0) query.set("populate", String(options.populate));
  if (options.segments !== void 0) query.set("segments", list(options.segments));
  if (options.variants !== void 0) query.set("variants", list(options.variants));
  return query;
}
function listQuery(options = {}) {
  const query = readQuery(options);
  if (options.where !== void 0) query.set("where", JSON.stringify(options.where));
  if (options.orderBy !== void 0) query.set("orderBy", options.orderBy);
  for (const key of ["first", "last", "skip"]) {
    const value = options[key];
    if (value !== void 0) query.set(key, String(value));
  }
  if (options.after !== void 0) query.set("after", options.after);
  if (options.before !== void 0) query.set("before", options.before);
  if (options.count !== void 0) query.set("count", String(options.count));
  if (options.distanceFrom !== void 0) {
    const { latitude, longitude } = options.distanceFrom;
    query.set("distanceFrom", `${latitude},${longitude}`);
  }
  return query;
}
function writeQuery(options = {}) {
  const query = new URLSearchParams();
  if (options.locale !== void 0) query.set("locale", options.locale);
  return query;
}
function idAndOptions(idOrOptions, options) {
  return typeof idOrOptions === "string" ? { id: idOrOptions, options } : { id: void 0, options: idOrOptions };
}
async function getEntry(remote, collection, idOrOptions, maybeOptions) {
  const { id, options } = idAndOptions(idOrOptions, maybeOptions);
  try {
    const answer = await call(
      remote,
      restPath(collection, id, void 0, readQuery(options))
    );
    return answer.data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && error.code === "NOT_FOUND") {
      return null;
    }
    throw error;
  }
}
var listEntries = (remote, collection, options) => call(remote, restPath(collection, void 0, void 0, listQuery(options)));
var createEntry = async (remote, collection, fields, options) => (await call(
  remote,
  restPath(collection, void 0, void 0, writeQuery(options)),
  { method: "POST", body: JSON.stringify(fields) }
)).data;
var updateEntry = async (remote, collection, id, fields, options) => (await call(
  remote,
  restPath(collection, id, void 0, writeQuery(options)),
  { method: "PATCH", body: JSON.stringify(fields) }
)).data;
var upsertSingleton = async (remote, collection, fields, options) => (await call(
  remote,
  restPath(collection, void 0, void 0, writeQuery(options)),
  { method: "PUT", body: JSON.stringify(fields) }
)).data;
function publishEntry(remote, collection, idOrOptions, maybeOptions) {
  const { id, options } = idAndOptions(idOrOptions, maybeOptions);
  return call(remote, restPath(collection, id, "publish"), {
    method: "POST",
    body: JSON.stringify(options ?? {})
  });
}
async function unpublishEntry(remote, collection, idOrOptions, maybeOptions) {
  const { id, options } = idAndOptions(idOrOptions, maybeOptions);
  const answer = await call(remote, restPath(collection, id, "unpublish"), {
    method: "POST",
    body: JSON.stringify(options ?? {})
  });
  return answer.data;
}
async function deleteEntry(remote, collection, id) {
  await call(remote, restPath(collection, id), { method: "DELETE" });
}
function createContentApi(remote) {
  function get(collection, idOrOptions, options) {
    return typeof idOrOptions === "string" ? getEntry(remote, collection, idOrOptions, options) : getEntry(remote, collection, idOrOptions);
  }
  function publish(collection, idOrOptions, options) {
    return typeof idOrOptions === "string" ? publishEntry(remote, collection, idOrOptions, options) : publishEntry(remote, collection, idOrOptions);
  }
  function unpublish(collection, idOrOptions, options) {
    return typeof idOrOptions === "string" ? unpublishEntry(remote, collection, idOrOptions, options) : unpublishEntry(remote, collection, idOrOptions);
  }
  return {
    get,
    list: (collection, options) => listEntries(remote, collection, options),
    create: (collection, fields, options) => createEntry(remote, collection, fields, options),
    update: (collection, id, fields, options) => updateEntry(remote, collection, id, fields, options),
    upsert: (collection, fields, options) => upsertSingleton(remote, collection, fields, options),
    publish,
    unpublish,
    delete: (collection, id) => deleteEntry(remote, collection, id)
  };
}

// src/environments.ts
var listEnvironments = (remote) => call(remote, "/management/v1/environments");
var cloneEnvironment = (remote, clone) => post(
  remote,
  "environments/clone",
  clone
);
var cloneStatus = async (remote, id) => (await call(
  remote,
  `/management/v1/environments/clone?id=${encodeURIComponent(id)}`
)).clone;
var promoteAlias = (remote, alias, environment) => post(remote, "aliases/promote", { alias, environment });
var rollbackAlias = (remote, alias) => post(remote, "aliases/rollback", { alias });
var schemaDiff = (remote, from, to) => call(remote, `/management/v1/schema/diff?${new URLSearchParams({ from, to })}`);
var proposeSchemaDiff = (remote, diff) => post(
  remote,
  "schema/diff",
  diff
);

// src/graphql.ts
async function managementGraphql(remote, query, variables) {
  const response = await send(remote, "/management/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${remote.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, ...variables ? { variables } : {} })
  });
  const text = await response.text();
  let answer = {};
  try {
    answer = JSON.parse(text);
  } catch {
    throw new ApiError(response.status, "HTTP_ERROR", `${response.status} ${text.slice(0, 200)}`);
  }
  const [first] = answer.errors ?? [];
  if (first || answer.data == null) {
    throw new ApiError(
      response.status,
      first?.extensions?.code ?? "GRAPHQL_ERROR",
      first?.message ?? "The answer has no data",
      first?.extensions?.details
    );
  }
  return answer.data;
}
var fetchManagementSdl = (remote) => fetchText(remote, "/management/graphql/schema.graphql");

// src/releases.ts
var listReleases = async (remote) => (await call(remote, "/management/v1/releases")).releases;
var listSchedules = async (remote) => (await call(remote, "/management/v1/schedules")).schedules;
var runRelease = (remote, releaseId) => post(remote, "releases/run", { releaseId });

// src/schema.ts
var fetchSchema = (remote) => call(remote, "/management/v1/schema");
var applyPlan = (remote, plan) => call(remote, "/management/v1/schema/apply", {
  method: "POST",
  body: JSON.stringify(plan)
});
async function planSchemaConfig(remote, config) {
  const live = await fetchSchema(remote);
  const desired = resolveConfig(config, live.snapshot, { keepUndeclared: true });
  const { ops, destructive } = planSchema(
    live.snapshot,
    desired,
    migrationValuesOf(config, desired)
  );
  return { baseSchemaVersion: live.schemaVersion, ops, destructive };
}
async function applySchemaConfig(remote, config, options = {}) {
  const plan = await planSchemaConfig(remote, config);
  if (plan.ops.length === 0) {
    return { changesetId: null, schemaVersion: plan.baseSchemaVersion, ops: [] };
  }
  const applied = await applyPlan(remote, {
    baseSchemaVersion: plan.baseSchemaVersion,
    ops: plan.ops,
    title: options.title ?? `Schema from code: ${plan.ops.length} change(s)`,
    confirmDestructive: options.confirmDestructive ?? false
  });
  return { ...applied, ops: plan.ops };
}
var fetchSdl = (remote) => fetchText(remote, "/graphql/schema.graphql");
var listChangesets = async (remote, status) => (await call(
  remote,
  `/management/v1/changesets${status ? `?status=${status}` : ""}`
)).changesets;
var proposeChangeset = (remote, changes) => post(remote, "changesets", changes);
var applyChangeset = (remote, id, confirmDestructive = false) => post(remote, "changesets/apply", {
  id,
  confirmDestructive
});
var discardChangeset = (remote, id) => post(remote, "changesets/discard", { id });

// src/settings.ts
var SETTINGS_SECTIONS = [
  "stages",
  "locales",
  "roles",
  "webhooks",
  "workflows",
  "previewUrls",
  "validators"
];
var fetchSettings = (remote) => call(remote, "/management/v1/settings");
var applySettings = (remote, plan) => call(
  remote,
  "/management/v1/settings/apply",
  { method: "POST", body: JSON.stringify(plan) }
);

// src/tokens.ts
var fetchViewer = (remote) => call(remote, "/management/v1/viewer");
var listTokens = async (remote) => (await call(remote, "/management/v1/tokens")).tokens;
var createToken = (remote, token) => post(remote, "tokens", token);
var revokeToken = (remote, id) => post(remote, "tokens/revoke", { id });
var setTokenIpAllowlist = (remote, id, ipAllowlist) => post(remote, "tokens/ip-allowlist", { id, ipAllowlist });

// src/client.ts
var ManagementClient = class {
  constructor(remote) {
    this.remote = remote;
    this.content = createContentApi(remote);
  }
  /** Entries over the REST Content API: get, list, create, update, upsert, publish, unpublish, delete. */
  content;
  /** The calling token, its project and environment. */
  viewer() {
    return fetchViewer(this.remote);
  }
  /** Runs a GraphQL Management API operation and returns its data. */
  graphql(query, variables) {
    return managementGraphql(this.remote, query, variables);
  }
  schema = {
    get: () => fetchSchema(this.remote),
    apply: (plan) => applyPlan(this.remote, plan),
    /**
     * The ops that make the live schema match `config` (`defineModel` & co., by apiId); keeps
     * what the config leaves out. See planSchemaConfig.
     */
    plan: (config) => planSchemaConfig(this.remote, config),
    /** Plans `config` and applies it; sends nothing when there's nothing to change. */
    applyConfig: (config, options) => applySchemaConfig(this.remote, config, options),
    /** The Content API's SDL, as the token sees it. */
    contentSdl: () => fetchSdl(this.remote),
    /** The Management API's SDL. */
    managementSdl: () => fetchManagementSdl(this.remote),
    diff: (from, to) => schemaDiff(this.remote, from, to),
    proposeDiff: (diff) => proposeSchemaDiff(this.remote, diff)
  };
  changesets = {
    list: (status) => listChangesets(this.remote, status),
    propose: (changes) => proposeChangeset(this.remote, changes),
    apply: (id, confirmDestructive = false) => applyChangeset(this.remote, id, confirmDestructive),
    discard: (id) => discardChangeset(this.remote, id)
  };
  settings = {
    get: () => fetchSettings(this.remote),
    apply: (plan) => applySettings(this.remote, plan)
  };
  tokens = {
    list: () => listTokens(this.remote),
    create: (token) => createToken(this.remote, token),
    revoke: (id) => revokeToken(this.remote, id),
    setIpAllowlist: (id, ipAllowlist) => setTokenIpAllowlist(this.remote, id, ipAllowlist)
  };
  environments = {
    list: () => listEnvironments(this.remote),
    clone: (clone) => cloneEnvironment(this.remote, clone),
    cloneStatus: (id) => cloneStatus(this.remote, id),
    promote: (alias, environment) => promoteAlias(this.remote, alias, environment),
    rollback: (alias) => rollbackAlias(this.remote, alias)
  };
  releases = {
    list: () => listReleases(this.remote),
    schedules: () => listSchedules(this.remote),
    run: (releaseId) => runRelease(this.remote, releaseId)
  };
};
export {
  ApiError,
  ConfigError,
  ManagementClient,
  SETTINGS_SECTIONS,
  SchemaError,
  applyChangeset,
  applyPlan,
  applySchemaConfig,
  applySettings,
  call,
  cloneEnvironment,
  cloneStatus,
  createContentApi,
  createEntry,
  createToken,
  defineEnumeration,
  defineField,
  defineGroup,
  defineModel,
  defineTaxonomy,
  deleteEntry,
  discardChangeset,
  fetchManagementSdl,
  fetchSchema,
  fetchSdl,
  fetchSettings,
  fetchViewer,
  getEntry,
  listChangesets,
  listEntries,
  listEnvironments,
  listReleases,
  listSchedules,
  listTokens,
  managementGraphql,
  newId,
  planSchemaConfig,
  promoteAlias,
  proposeChangeset,
  proposeSchemaDiff,
  publishEntry,
  revokeToken,
  rollbackAlias,
  runRelease,
  schemaDiff,
  setTokenIpAllowlist,
  unpublishEntry,
  updateEntry,
  upsertSingleton
};
