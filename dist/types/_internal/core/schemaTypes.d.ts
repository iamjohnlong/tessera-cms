import { type Infer } from "convex/values";
export declare const fieldTypeV: import("convex/values").VUnion<"asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url", import("convex/values").VLiteral<"asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url", "required">[], "required", never>;
export declare const validationsV: import("convex/values").VObject<{
    custom?: string[] | undefined;
    max?: number | undefined;
    maxItems?: number | undefined;
    maxLength?: number | undefined;
    min?: number | undefined;
    minItems?: number | undefined;
    minLength?: number | undefined;
    pattern?: {
        flags?: string | undefined;
        message?: string | undefined;
        regex: string;
    } | undefined;
}, {
    minLength: import("convex/values").VFloat64<number | undefined, "optional">;
    maxLength: import("convex/values").VFloat64<number | undefined, "optional">;
    min: import("convex/values").VFloat64<number | undefined, "optional">;
    max: import("convex/values").VFloat64<number | undefined, "optional">;
    minItems: import("convex/values").VFloat64<number | undefined, "optional">;
    maxItems: import("convex/values").VFloat64<number | undefined, "optional">;
    pattern: import("convex/values").VObject<{
        flags?: string | undefined;
        message?: string | undefined;
        regex: string;
    } | undefined, {
        regex: import("convex/values").VString<string, "required">;
        flags: import("convex/values").VString<string | undefined, "optional">;
        message: import("convex/values").VString<string | undefined, "optional">;
    }, "optional", "flags" | "message" | "regex">;
    /**
     * FS-07: custom validators (`cvl_…`, docs/CUSTOM-VALIDATORS.md) the value must pass, run in
     * the server's sandbox on save and/or publish as each validator says.
     */
    custom: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
}, "required", "custom" | "max" | "maxItems" | "maxLength" | "min" | "minItems" | "minLength" | "pattern" | "pattern.flags" | "pattern.message" | "pattern.regex">;
/**
 * Conditional fields (MOD-14): operators of a condition rule. `eq`/`not`/`in` compare the other
 * field's value (a list field: whether it contains the value); `isEmpty`/`isNotEmpty` take none.
 */
export declare const FIELD_CONDITION_OPS: readonly ["eq", "not", "in", "isEmpty", "isNotEmpty"];
export type FieldConditionOp = (typeof FIELD_CONDITION_OPS)[number];
/** One rule: another field of the same model (or component), by id, an operator and a value. */
export declare const fieldConditionRuleV: import("convex/values").VObject<{
    fieldId: string;
    op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
    value?: any;
}, {
    fieldId: import("convex/values").VString<string, "required">;
    op: import("convex/values").VUnion<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", import("convex/values").VLiteral<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", "required">[], "required", never>;
    /** `eq`/`not`: one value; `in`: a list of values; absent for `isEmpty`/`isNotEmpty`. */
    value: import("convex/values").VAny<any, "optional", string>;
}, "required", "fieldId" | "op" | "value" | `value.${string}`>;
/** Rules combined: `all` must hold, or `any` one of them. */
export declare const fieldConditionV: import("convex/values").VObject<{
    match: "all" | "any";
    rules: {
        fieldId: string;
        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
        value?: any;
    }[];
}, {
    match: import("convex/values").VUnion<"all" | "any", [import("convex/values").VLiteral<"all", "required">, import("convex/values").VLiteral<"any", "required">], "required", never>;
    rules: import("convex/values").VArray<{
        fieldId: string;
        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
        value?: any;
    }[], import("convex/values").VObject<{
        fieldId: string;
        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
        value?: any;
    }, {
        fieldId: import("convex/values").VString<string, "required">;
        op: import("convex/values").VUnion<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", import("convex/values").VLiteral<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", "required">[], "required", never>;
        /** `eq`/`not`: one value; `in`: a list of values; absent for `isEmpty`/`isNotEmpty`. */
        value: import("convex/values").VAny<any, "optional", string>;
    }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
}, "required", "match" | "rules">;
/**
 * Asset fields (FS-03/FT-16): what a file must be like, checked by the API on every write.
 * Sizes are bytes; dimensions are pixels and apply to images (a file without dimensions fails
 * them). `aspectRatio` is `width:height`, like `16:9`, matched within 1%.
 */
export declare const assetRulesV: import("convex/values").VObject<{
    aspectRatio?: string | undefined;
    maxBytes?: number | undefined;
    maxHeight?: number | undefined;
    maxWidth?: number | undefined;
    minBytes?: number | undefined;
    minHeight?: number | undefined;
    minWidth?: number | undefined;
}, {
    minBytes: import("convex/values").VFloat64<number | undefined, "optional">;
    maxBytes: import("convex/values").VFloat64<number | undefined, "optional">;
    minWidth: import("convex/values").VFloat64<number | undefined, "optional">;
    maxWidth: import("convex/values").VFloat64<number | undefined, "optional">;
    minHeight: import("convex/values").VFloat64<number | undefined, "optional">;
    maxHeight: import("convex/values").VFloat64<number | undefined, "optional">;
    aspectRatio: import("convex/values").VString<string | undefined, "optional">;
}, "required", "aspectRatio" | "maxBytes" | "maxHeight" | "maxWidth" | "minBytes" | "minHeight" | "minWidth">;
export declare const fieldConfigV: import("convex/values").VObject<{
    allowAssetEmbeds?: boolean | undefined;
    allowedComponentIds?: string[] | undefined;
    allowedMimeTypes?: string[] | undefined;
    allowedModelIds?: string[] | undefined;
    assetRules?: {
        aspectRatio?: string | undefined;
        maxBytes?: number | undefined;
        maxHeight?: number | undefined;
        maxWidth?: number | undefined;
        minBytes?: number | undefined;
        minHeight?: number | undefined;
        minWidth?: number | undefined;
    } | undefined;
    codeLanguage?: string | undefined;
    enumerationId?: string | undefined;
    inverseOf?: {
        fieldId: string;
        modelId: string;
    } | undefined;
    jsonSchema?: string | undefined;
    leafOnly?: boolean | undefined;
    remoteRequest?: {
        body?: string | undefined;
        method?: "GET" | "POST" | undefined;
        path?: string | undefined;
        query?: string | undefined;
        resultPath?: string | undefined;
        variables?: string | undefined;
    } | undefined;
    remoteSourceId?: string | undefined;
    remoteType?: string | undefined;
    requiredWhen?: {
        match: "all" | "any";
        rules: {
            fieldId: string;
            op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
            value?: any;
        }[];
    } | undefined;
    rootTermId?: string | undefined;
    showWhen?: {
        match: "all" | "any";
        rules: {
            fieldId: string;
            op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
            value?: any;
        }[];
    } | undefined;
    slugSourceFieldId?: string | undefined;
    slugTemplate?: string | undefined;
    stega?: boolean | undefined;
    taxonomyId?: string | undefined;
}, {
    allowedModelIds: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
    /**
     * Two-way references (MOD-06, inverse.ts): this reference field is the inverse of another
     * model's reference field (the owning side, by stable ids). It stores nothing: its value is
     * the entries whose owning field points at the entry. `allowedModelIds` is the owning model.
     */
    inverseOf: import("convex/values").VObject<{
        fieldId: string;
        modelId: string;
    } | undefined, {
        modelId: import("convex/values").VString<string, "required">;
        fieldId: import("convex/values").VString<string, "required">;
    }, "optional", "fieldId" | "modelId">;
    allowedComponentIds: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
    enumerationId: import("convex/values").VString<string | undefined, "optional">;
    slugSourceFieldId: import("convex/values").VString<string | undefined, "optional">;
    /**
     * Slug fields (FT-04, slugTemplate.ts): the slug is built from other fields, by field id, like
     * `{fld_a.fld_b}/{fld_c}`; a dotted path reads a field of the entry a single reference points
     * to. Used instead of `slugSourceFieldId`.
     */
    slugTemplate: import("convex/values").VString<string | undefined, "optional">;
    /**
     * JSON fields (FT-09): a JSON Schema (as JSON text, since Convex keys can't start with `$`) the
     * value must match, on every write.
     */
    jsonSchema: import("convex/values").VString<string | undefined, "optional">;
    /** Code fields (FT-19): the language, one of CODE_LANGUAGES; absent: plaintext. */
    codeLanguage: import("convex/values").VString<string | undefined, "optional">;
    /** Asset fields: size and dimension rules for the file. */
    assetRules: import("convex/values").VObject<{
        aspectRatio?: string | undefined;
        maxBytes?: number | undefined;
        maxHeight?: number | undefined;
        maxWidth?: number | undefined;
        minBytes?: number | undefined;
        minHeight?: number | undefined;
        minWidth?: number | undefined;
    } | undefined, {
        minBytes: import("convex/values").VFloat64<number | undefined, "optional">;
        maxBytes: import("convex/values").VFloat64<number | undefined, "optional">;
        minWidth: import("convex/values").VFloat64<number | undefined, "optional">;
        maxWidth: import("convex/values").VFloat64<number | undefined, "optional">;
        minHeight: import("convex/values").VFloat64<number | undefined, "optional">;
        maxHeight: import("convex/values").VFloat64<number | undefined, "optional">;
        aspectRatio: import("convex/values").VString<string | undefined, "optional">;
    }, "optional", "aspectRatio" | "maxBytes" | "maxHeight" | "maxWidth" | "minBytes" | "minHeight" | "minWidth">;
    /** Conditional fields: the field shows in the editor (and is validated) only when this holds. */
    showWhen: import("convex/values").VObject<{
        match: "all" | "any";
        rules: {
            fieldId: string;
            op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
            value?: any;
        }[];
    } | undefined, {
        match: import("convex/values").VUnion<"all" | "any", [import("convex/values").VLiteral<"all", "required">, import("convex/values").VLiteral<"any", "required">], "required", never>;
        rules: import("convex/values").VArray<{
            fieldId: string;
            op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
            value?: any;
        }[], import("convex/values").VObject<{
            fieldId: string;
            op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
            value?: any;
        }, {
            fieldId: import("convex/values").VString<string, "required">;
            op: import("convex/values").VUnion<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", import("convex/values").VLiteral<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", "required">[], "required", never>;
            /** `eq`/`not`: one value; `in`: a list of values; absent for `isEmpty`/`isNotEmpty`. */
            value: import("convex/values").VAny<any, "optional", string>;
        }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
    }, "optional", "match" | "rules">;
    /** Conditional fields: the field is required to publish when this holds (and it's shown). */
    requiredWhen: import("convex/values").VObject<{
        match: "all" | "any";
        rules: {
            fieldId: string;
            op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
            value?: any;
        }[];
    } | undefined, {
        match: import("convex/values").VUnion<"all" | "any", [import("convex/values").VLiteral<"all", "required">, import("convex/values").VLiteral<"any", "required">], "required", never>;
        rules: import("convex/values").VArray<{
            fieldId: string;
            op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
            value?: any;
        }[], import("convex/values").VObject<{
            fieldId: string;
            op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
            value?: any;
        }, {
            fieldId: import("convex/values").VString<string, "required">;
            op: import("convex/values").VUnion<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", import("convex/values").VLiteral<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", "required">[], "required", never>;
            /** `eq`/`not`: one value; `in`: a list of values; absent for `isEmpty`/`isNotEmpty`. */
            value: import("convex/values").VAny<any, "optional", string>;
        }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
    }, "optional", "match" | "rules">;
    /**
     * Asset fields: MIME types an asset may have, exact or with a wildcard subtype (`image/*`).
     * Rich text fields with `allowAssetEmbeds`: the file types embedded assets may have.
     */
    allowedMimeTypes: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
    /** Rich text fields: assets of the library may be embedded (docs/RICH-TEXT.md). */
    allowAssetEmbeds: import("convex/values").VBoolean<boolean | undefined, "optional">;
    /** Taxonomy fields: the taxonomy (`tax_…`) whose terms the field takes. */
    taxonomyId: import("convex/values").VString<string | undefined, "optional">;
    /** Taxonomy fields: only terms without children may be picked. */
    leafOnly: import("convex/values").VBoolean<boolean | undefined, "optional">;
    /** Taxonomy fields: only this term (`trm_…`) and its descendants may be picked. */
    rootTermId: import("convex/values").VString<string | undefined, "optional">;
    /** Remote and external reference fields: the remote source's stable id (`rsc_…`). */
    remoteSourceId: import("convex/values").VString<string | undefined, "optional">;
    /** Remote and external reference fields: the source's SDL type (without its type prefix). */
    remoteType: import("convex/values").VString<string | undefined, "optional">;
    /** Remote fields: what to ask the source, templated with `{{doc.<apiId>}}` and `{{locale}}`. */
    remoteRequest: import("convex/values").VObject<{
        body?: string | undefined;
        method?: "GET" | "POST" | undefined;
        path?: string | undefined;
        query?: string | undefined;
        resultPath?: string | undefined;
        variables?: string | undefined;
    } | undefined, {
        method: import("convex/values").VUnion<"GET" | "POST" | undefined, [import("convex/values").VLiteral<"GET", "required">, import("convex/values").VLiteral<"POST", "required">], "optional", never>;
        path: import("convex/values").VString<string | undefined, "optional">;
        body: import("convex/values").VString<string | undefined, "optional">;
        query: import("convex/values").VString<string | undefined, "optional">;
        variables: import("convex/values").VString<string | undefined, "optional">;
        resultPath: import("convex/values").VString<string | undefined, "optional">;
    }, "optional", "body" | "method" | "path" | "query" | "resultPath" | "variables">;
    /**
     * Text fields: `false` keeps the field's values free of stega in preview reads (visual
     * editing, docs/VISUAL-EDITING.md), e.g. text used as an id or in markup attributes.
     */
    stega: import("convex/values").VBoolean<boolean | undefined, "optional">;
}, "required", "allowAssetEmbeds" | "allowedComponentIds" | "allowedMimeTypes" | "allowedModelIds" | "assetRules" | "assetRules.aspectRatio" | "assetRules.maxBytes" | "assetRules.maxHeight" | "assetRules.maxWidth" | "assetRules.minBytes" | "assetRules.minHeight" | "assetRules.minWidth" | "codeLanguage" | "enumerationId" | "inverseOf" | "inverseOf.fieldId" | "inverseOf.modelId" | "jsonSchema" | "leafOnly" | "remoteRequest" | "remoteRequest.body" | "remoteRequest.method" | "remoteRequest.path" | "remoteRequest.query" | "remoteRequest.resultPath" | "remoteRequest.variables" | "remoteSourceId" | "remoteType" | "requiredWhen" | "requiredWhen.match" | "requiredWhen.rules" | "rootTermId" | "showWhen" | "showWhen.match" | "showWhen.rules" | "slugSourceFieldId" | "slugTemplate" | "stega" | "taxonomyId">;
export declare const visibilityV: import("convex/values").VUnion<"apiOnly" | "hidden" | "readOnly" | "readWrite", [import("convex/values").VLiteral<"readWrite", "required">, import("convex/values").VLiteral<"readOnly", "required">, import("convex/values").VLiteral<"hidden", "required">, import("convex/values").VLiteral<"apiOnly", "required">], "required", never>;
export declare const fieldDefV: import("convex/values").VObject<{
    aiInstructions?: string | undefined;
    apiId: string;
    config?: {
        allowAssetEmbeds?: boolean | undefined;
        allowedComponentIds?: string[] | undefined;
        allowedMimeTypes?: string[] | undefined;
        allowedModelIds?: string[] | undefined;
        assetRules?: {
            aspectRatio?: string | undefined;
            maxBytes?: number | undefined;
            maxHeight?: number | undefined;
            maxWidth?: number | undefined;
            minBytes?: number | undefined;
            minHeight?: number | undefined;
            minWidth?: number | undefined;
        } | undefined;
        codeLanguage?: string | undefined;
        enumerationId?: string | undefined;
        inverseOf?: {
            fieldId: string;
            modelId: string;
        } | undefined;
        jsonSchema?: string | undefined;
        leafOnly?: boolean | undefined;
        remoteRequest?: {
            body?: string | undefined;
            method?: "GET" | "POST" | undefined;
            path?: string | undefined;
            query?: string | undefined;
            resultPath?: string | undefined;
            variables?: string | undefined;
        } | undefined;
        remoteSourceId?: string | undefined;
        remoteType?: string | undefined;
        requiredWhen?: {
            match: "all" | "any";
            rules: {
                fieldId: string;
                op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                value?: any;
            }[];
        } | undefined;
        rootTermId?: string | undefined;
        showWhen?: {
            match: "all" | "any";
            rules: {
                fieldId: string;
                op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                value?: any;
            }[];
        } | undefined;
        slugSourceFieldId?: string | undefined;
        slugTemplate?: string | undefined;
        stega?: boolean | undefined;
        taxonomyId?: string | undefined;
    } | undefined;
    deprecated?: boolean | undefined;
    deprecationReason?: string | undefined;
    description?: string | undefined;
    displayName: string;
    filterable: boolean;
    groupId?: string | undefined;
    id: string;
    initialValue?: any;
    list: boolean;
    localized: boolean;
    placeholder?: string | undefined;
    required: boolean;
    searchable: boolean;
    type: "asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url";
    unique: boolean;
    validations?: {
        custom?: string[] | undefined;
        max?: number | undefined;
        maxItems?: number | undefined;
        maxLength?: number | undefined;
        min?: number | undefined;
        minItems?: number | undefined;
        minLength?: number | undefined;
        pattern?: {
            flags?: string | undefined;
            message?: string | undefined;
            regex: string;
        } | undefined;
    } | undefined;
    variant?: boolean | undefined;
    visibility: "apiOnly" | "hidden" | "readOnly" | "readWrite";
}, {
    id: import("convex/values").VString<string, "required">;
    apiId: import("convex/values").VString<string, "required">;
    displayName: import("convex/values").VString<string, "required">;
    description: import("convex/values").VString<string | undefined, "optional">;
    /** FS-06: the hint the Studio shows in the empty input. */
    placeholder: import("convex/values").VString<string | undefined, "optional">;
    /**
     * FS-06: what AI Assist and content agents are told about the field; they fall back to the
     * description (the editors' help text) when it's absent.
     */
    aiInstructions: import("convex/values").VString<string | undefined, "optional">;
    /**
     * FS-08: the field is on its way out. The GraphQL field gets `@deprecated(reason:)`, OpenAPI
     * `deprecated: true`, and the Studio warns about it. Absent when false.
     */
    deprecated: import("convex/values").VBoolean<boolean | undefined, "optional">;
    /** FS-08: why, and what to use instead; only on deprecated fields. */
    deprecationReason: import("convex/values").VString<string | undefined, "optional">;
    type: import("convex/values").VUnion<"asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url", import("convex/values").VLiteral<"asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url", "required">[], "required", never>;
    list: import("convex/values").VBoolean<boolean, "required">;
    required: import("convex/values").VBoolean<boolean, "required">;
    unique: import("convex/values").VBoolean<boolean, "required">;
    localized: import("convex/values").VBoolean<boolean, "required">;
    visibility: import("convex/values").VUnion<"apiOnly" | "hidden" | "readOnly" | "readWrite", [import("convex/values").VLiteral<"readWrite", "required">, import("convex/values").VLiteral<"readOnly", "required">, import("convex/values").VLiteral<"hidden", "required">, import("convex/values").VLiteral<"apiOnly", "required">], "required", never>;
    filterable: import("convex/values").VBoolean<boolean, "required">;
    searchable: import("convex/values").VBoolean<boolean, "required">;
    initialValue: import("convex/values").VAny<any, "optional", string>;
    validations: import("convex/values").VObject<{
        custom?: string[] | undefined;
        max?: number | undefined;
        maxItems?: number | undefined;
        maxLength?: number | undefined;
        min?: number | undefined;
        minItems?: number | undefined;
        minLength?: number | undefined;
        pattern?: {
            flags?: string | undefined;
            message?: string | undefined;
            regex: string;
        } | undefined;
    } | undefined, {
        minLength: import("convex/values").VFloat64<number | undefined, "optional">;
        maxLength: import("convex/values").VFloat64<number | undefined, "optional">;
        min: import("convex/values").VFloat64<number | undefined, "optional">;
        max: import("convex/values").VFloat64<number | undefined, "optional">;
        minItems: import("convex/values").VFloat64<number | undefined, "optional">;
        maxItems: import("convex/values").VFloat64<number | undefined, "optional">;
        pattern: import("convex/values").VObject<{
            flags?: string | undefined;
            message?: string | undefined;
            regex: string;
        } | undefined, {
            regex: import("convex/values").VString<string, "required">;
            flags: import("convex/values").VString<string | undefined, "optional">;
            message: import("convex/values").VString<string | undefined, "optional">;
        }, "optional", "flags" | "message" | "regex">;
        /**
         * FS-07: custom validators (`cvl_…`, docs/CUSTOM-VALIDATORS.md) the value must pass, run in
         * the server's sandbox on save and/or publish as each validator says.
         */
        custom: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
    }, "optional", "custom" | "max" | "maxItems" | "maxLength" | "min" | "minItems" | "minLength" | "pattern" | "pattern.flags" | "pattern.message" | "pattern.regex">;
    config: import("convex/values").VObject<{
        allowAssetEmbeds?: boolean | undefined;
        allowedComponentIds?: string[] | undefined;
        allowedMimeTypes?: string[] | undefined;
        allowedModelIds?: string[] | undefined;
        assetRules?: {
            aspectRatio?: string | undefined;
            maxBytes?: number | undefined;
            maxHeight?: number | undefined;
            maxWidth?: number | undefined;
            minBytes?: number | undefined;
            minHeight?: number | undefined;
            minWidth?: number | undefined;
        } | undefined;
        codeLanguage?: string | undefined;
        enumerationId?: string | undefined;
        inverseOf?: {
            fieldId: string;
            modelId: string;
        } | undefined;
        jsonSchema?: string | undefined;
        leafOnly?: boolean | undefined;
        remoteRequest?: {
            body?: string | undefined;
            method?: "GET" | "POST" | undefined;
            path?: string | undefined;
            query?: string | undefined;
            resultPath?: string | undefined;
            variables?: string | undefined;
        } | undefined;
        remoteSourceId?: string | undefined;
        remoteType?: string | undefined;
        requiredWhen?: {
            match: "all" | "any";
            rules: {
                fieldId: string;
                op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                value?: any;
            }[];
        } | undefined;
        rootTermId?: string | undefined;
        showWhen?: {
            match: "all" | "any";
            rules: {
                fieldId: string;
                op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                value?: any;
            }[];
        } | undefined;
        slugSourceFieldId?: string | undefined;
        slugTemplate?: string | undefined;
        stega?: boolean | undefined;
        taxonomyId?: string | undefined;
    } | undefined, {
        allowedModelIds: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
        /**
         * Two-way references (MOD-06, inverse.ts): this reference field is the inverse of another
         * model's reference field (the owning side, by stable ids). It stores nothing: its value is
         * the entries whose owning field points at the entry. `allowedModelIds` is the owning model.
         */
        inverseOf: import("convex/values").VObject<{
            fieldId: string;
            modelId: string;
        } | undefined, {
            modelId: import("convex/values").VString<string, "required">;
            fieldId: import("convex/values").VString<string, "required">;
        }, "optional", "fieldId" | "modelId">;
        allowedComponentIds: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
        enumerationId: import("convex/values").VString<string | undefined, "optional">;
        slugSourceFieldId: import("convex/values").VString<string | undefined, "optional">;
        /**
         * Slug fields (FT-04, slugTemplate.ts): the slug is built from other fields, by field id, like
         * `{fld_a.fld_b}/{fld_c}`; a dotted path reads a field of the entry a single reference points
         * to. Used instead of `slugSourceFieldId`.
         */
        slugTemplate: import("convex/values").VString<string | undefined, "optional">;
        /**
         * JSON fields (FT-09): a JSON Schema (as JSON text, since Convex keys can't start with `$`) the
         * value must match, on every write.
         */
        jsonSchema: import("convex/values").VString<string | undefined, "optional">;
        /** Code fields (FT-19): the language, one of CODE_LANGUAGES; absent: plaintext. */
        codeLanguage: import("convex/values").VString<string | undefined, "optional">;
        /** Asset fields: size and dimension rules for the file. */
        assetRules: import("convex/values").VObject<{
            aspectRatio?: string | undefined;
            maxBytes?: number | undefined;
            maxHeight?: number | undefined;
            maxWidth?: number | undefined;
            minBytes?: number | undefined;
            minHeight?: number | undefined;
            minWidth?: number | undefined;
        } | undefined, {
            minBytes: import("convex/values").VFloat64<number | undefined, "optional">;
            maxBytes: import("convex/values").VFloat64<number | undefined, "optional">;
            minWidth: import("convex/values").VFloat64<number | undefined, "optional">;
            maxWidth: import("convex/values").VFloat64<number | undefined, "optional">;
            minHeight: import("convex/values").VFloat64<number | undefined, "optional">;
            maxHeight: import("convex/values").VFloat64<number | undefined, "optional">;
            aspectRatio: import("convex/values").VString<string | undefined, "optional">;
        }, "optional", "aspectRatio" | "maxBytes" | "maxHeight" | "maxWidth" | "minBytes" | "minHeight" | "minWidth">;
        /** Conditional fields: the field shows in the editor (and is validated) only when this holds. */
        showWhen: import("convex/values").VObject<{
            match: "all" | "any";
            rules: {
                fieldId: string;
                op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                value?: any;
            }[];
        } | undefined, {
            match: import("convex/values").VUnion<"all" | "any", [import("convex/values").VLiteral<"all", "required">, import("convex/values").VLiteral<"any", "required">], "required", never>;
            rules: import("convex/values").VArray<{
                fieldId: string;
                op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                value?: any;
            }[], import("convex/values").VObject<{
                fieldId: string;
                op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                value?: any;
            }, {
                fieldId: import("convex/values").VString<string, "required">;
                op: import("convex/values").VUnion<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", import("convex/values").VLiteral<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", "required">[], "required", never>;
                /** `eq`/`not`: one value; `in`: a list of values; absent for `isEmpty`/`isNotEmpty`. */
                value: import("convex/values").VAny<any, "optional", string>;
            }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
        }, "optional", "match" | "rules">;
        /** Conditional fields: the field is required to publish when this holds (and it's shown). */
        requiredWhen: import("convex/values").VObject<{
            match: "all" | "any";
            rules: {
                fieldId: string;
                op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                value?: any;
            }[];
        } | undefined, {
            match: import("convex/values").VUnion<"all" | "any", [import("convex/values").VLiteral<"all", "required">, import("convex/values").VLiteral<"any", "required">], "required", never>;
            rules: import("convex/values").VArray<{
                fieldId: string;
                op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                value?: any;
            }[], import("convex/values").VObject<{
                fieldId: string;
                op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                value?: any;
            }, {
                fieldId: import("convex/values").VString<string, "required">;
                op: import("convex/values").VUnion<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", import("convex/values").VLiteral<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", "required">[], "required", never>;
                /** `eq`/`not`: one value; `in`: a list of values; absent for `isEmpty`/`isNotEmpty`. */
                value: import("convex/values").VAny<any, "optional", string>;
            }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
        }, "optional", "match" | "rules">;
        /**
         * Asset fields: MIME types an asset may have, exact or with a wildcard subtype (`image/*`).
         * Rich text fields with `allowAssetEmbeds`: the file types embedded assets may have.
         */
        allowedMimeTypes: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
        /** Rich text fields: assets of the library may be embedded (docs/RICH-TEXT.md). */
        allowAssetEmbeds: import("convex/values").VBoolean<boolean | undefined, "optional">;
        /** Taxonomy fields: the taxonomy (`tax_…`) whose terms the field takes. */
        taxonomyId: import("convex/values").VString<string | undefined, "optional">;
        /** Taxonomy fields: only terms without children may be picked. */
        leafOnly: import("convex/values").VBoolean<boolean | undefined, "optional">;
        /** Taxonomy fields: only this term (`trm_…`) and its descendants may be picked. */
        rootTermId: import("convex/values").VString<string | undefined, "optional">;
        /** Remote and external reference fields: the remote source's stable id (`rsc_…`). */
        remoteSourceId: import("convex/values").VString<string | undefined, "optional">;
        /** Remote and external reference fields: the source's SDL type (without its type prefix). */
        remoteType: import("convex/values").VString<string | undefined, "optional">;
        /** Remote fields: what to ask the source, templated with `{{doc.<apiId>}}` and `{{locale}}`. */
        remoteRequest: import("convex/values").VObject<{
            body?: string | undefined;
            method?: "GET" | "POST" | undefined;
            path?: string | undefined;
            query?: string | undefined;
            resultPath?: string | undefined;
            variables?: string | undefined;
        } | undefined, {
            method: import("convex/values").VUnion<"GET" | "POST" | undefined, [import("convex/values").VLiteral<"GET", "required">, import("convex/values").VLiteral<"POST", "required">], "optional", never>;
            path: import("convex/values").VString<string | undefined, "optional">;
            body: import("convex/values").VString<string | undefined, "optional">;
            query: import("convex/values").VString<string | undefined, "optional">;
            variables: import("convex/values").VString<string | undefined, "optional">;
            resultPath: import("convex/values").VString<string | undefined, "optional">;
        }, "optional", "body" | "method" | "path" | "query" | "resultPath" | "variables">;
        /**
         * Text fields: `false` keeps the field's values free of stega in preview reads (visual
         * editing, docs/VISUAL-EDITING.md), e.g. text used as an id or in markup attributes.
         */
        stega: import("convex/values").VBoolean<boolean | undefined, "optional">;
    }, "optional", "allowAssetEmbeds" | "allowedComponentIds" | "allowedMimeTypes" | "allowedModelIds" | "assetRules" | "assetRules.aspectRatio" | "assetRules.maxBytes" | "assetRules.maxHeight" | "assetRules.maxWidth" | "assetRules.minBytes" | "assetRules.minHeight" | "assetRules.minWidth" | "codeLanguage" | "enumerationId" | "inverseOf" | "inverseOf.fieldId" | "inverseOf.modelId" | "jsonSchema" | "leafOnly" | "remoteRequest" | "remoteRequest.body" | "remoteRequest.method" | "remoteRequest.path" | "remoteRequest.query" | "remoteRequest.resultPath" | "remoteRequest.variables" | "remoteSourceId" | "remoteType" | "requiredWhen" | "requiredWhen.match" | "requiredWhen.rules" | "rootTermId" | "showWhen" | "showWhen.match" | "showWhen.rules" | "slugSourceFieldId" | "slugTemplate" | "stega" | "taxonomyId">;
    /** The id of the model's field group this field sits in; absent means ungrouped. */
    groupId: import("convex/values").VString<string | undefined, "optional">;
    /**
     * Variants (PERS-01, docs/VARIANTS.md): the field's value can differ per variant of an entry.
     * Only in models with `variants`; absent when false.
     */
    variant: import("convex/values").VBoolean<boolean | undefined, "optional">;
}, "required", "aiInstructions" | "apiId" | "config" | "config.allowAssetEmbeds" | "config.allowedComponentIds" | "config.allowedMimeTypes" | "config.allowedModelIds" | "config.assetRules" | "config.assetRules.aspectRatio" | "config.assetRules.maxBytes" | "config.assetRules.maxHeight" | "config.assetRules.maxWidth" | "config.assetRules.minBytes" | "config.assetRules.minHeight" | "config.assetRules.minWidth" | "config.codeLanguage" | "config.enumerationId" | "config.inverseOf" | "config.inverseOf.fieldId" | "config.inverseOf.modelId" | "config.jsonSchema" | "config.leafOnly" | "config.remoteRequest" | "config.remoteRequest.body" | "config.remoteRequest.method" | "config.remoteRequest.path" | "config.remoteRequest.query" | "config.remoteRequest.resultPath" | "config.remoteRequest.variables" | "config.remoteSourceId" | "config.remoteType" | "config.requiredWhen" | "config.requiredWhen.match" | "config.requiredWhen.rules" | "config.rootTermId" | "config.showWhen" | "config.showWhen.match" | "config.showWhen.rules" | "config.slugSourceFieldId" | "config.slugTemplate" | "config.stega" | "config.taxonomyId" | "deprecated" | "deprecationReason" | "description" | "displayName" | "filterable" | "groupId" | "id" | "initialValue" | "list" | "localized" | "placeholder" | "required" | "searchable" | "type" | "unique" | "validations" | "validations.custom" | "validations.max" | "validations.maxItems" | "validations.maxLength" | "validations.min" | "validations.minItems" | "validations.minLength" | "validations.pattern" | "validations.pattern.flags" | "validations.pattern.message" | "validations.pattern.regex" | "variant" | "visibility" | `initialValue.${string}`>;
/**
 * Editor layout only (Studio metadata, not part of the content APIs). A `tab` gets its own tab
 * in the entry editor; a `section` is a titled, collapsible block. Ungrouped fields render first,
 * or in a leading "Content" tab when the model has tabs.
 */
export declare const fieldGroupKindV: import("convex/values").VUnion<"section" | "tab", [import("convex/values").VLiteral<"tab", "required">, import("convex/values").VLiteral<"section", "required">], "required", never>;
export declare const fieldGroupDefV: import("convex/values").VObject<{
    apiId: string;
    collapsed?: boolean | undefined;
    description?: string | undefined;
    displayName: string;
    id: string;
    kind: "section" | "tab";
}, {
    id: import("convex/values").VString<string, "required">;
    apiId: import("convex/values").VString<string, "required">;
    displayName: import("convex/values").VString<string, "required">;
    kind: import("convex/values").VUnion<"section" | "tab", [import("convex/values").VLiteral<"tab", "required">, import("convex/values").VLiteral<"section", "required">], "required", never>;
    description: import("convex/values").VString<string | undefined, "optional">;
    /** Sections only: start collapsed in the editor. */
    collapsed: import("convex/values").VBoolean<boolean | undefined, "optional">;
}, "required", "apiId" | "collapsed" | "description" | "displayName" | "id" | "kind">;
export declare const modelKindV: import("convex/values").VUnion<"component" | "model" | "singleton", [import("convex/values").VLiteral<"model", "required">, import("convex/values").VLiteral<"singleton", "required">, import("convex/values").VLiteral<"component", "required">], "required", never>;
export declare const modelDefV: import("convex/values").VObject<{
    apiId: string;
    description?: string | undefined;
    displayName: string;
    fields: {
        aiInstructions?: string | undefined;
        apiId: string;
        config?: {
            allowAssetEmbeds?: boolean | undefined;
            allowedComponentIds?: string[] | undefined;
            allowedMimeTypes?: string[] | undefined;
            allowedModelIds?: string[] | undefined;
            assetRules?: {
                aspectRatio?: string | undefined;
                maxBytes?: number | undefined;
                maxHeight?: number | undefined;
                maxWidth?: number | undefined;
                minBytes?: number | undefined;
                minHeight?: number | undefined;
                minWidth?: number | undefined;
            } | undefined;
            codeLanguage?: string | undefined;
            enumerationId?: string | undefined;
            inverseOf?: {
                fieldId: string;
                modelId: string;
            } | undefined;
            jsonSchema?: string | undefined;
            leafOnly?: boolean | undefined;
            remoteRequest?: {
                body?: string | undefined;
                method?: "GET" | "POST" | undefined;
                path?: string | undefined;
                query?: string | undefined;
                resultPath?: string | undefined;
                variables?: string | undefined;
            } | undefined;
            remoteSourceId?: string | undefined;
            remoteType?: string | undefined;
            requiredWhen?: {
                match: "all" | "any";
                rules: {
                    fieldId: string;
                    op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                    value?: any;
                }[];
            } | undefined;
            rootTermId?: string | undefined;
            showWhen?: {
                match: "all" | "any";
                rules: {
                    fieldId: string;
                    op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                    value?: any;
                }[];
            } | undefined;
            slugSourceFieldId?: string | undefined;
            slugTemplate?: string | undefined;
            stega?: boolean | undefined;
            taxonomyId?: string | undefined;
        } | undefined;
        deprecated?: boolean | undefined;
        deprecationReason?: string | undefined;
        description?: string | undefined;
        displayName: string;
        filterable: boolean;
        groupId?: string | undefined;
        id: string;
        initialValue?: any;
        list: boolean;
        localized: boolean;
        placeholder?: string | undefined;
        required: boolean;
        searchable: boolean;
        type: "asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url";
        unique: boolean;
        validations?: {
            custom?: string[] | undefined;
            max?: number | undefined;
            maxItems?: number | undefined;
            maxLength?: number | undefined;
            min?: number | undefined;
            minItems?: number | undefined;
            minLength?: number | undefined;
            pattern?: {
                flags?: string | undefined;
                message?: string | undefined;
                regex: string;
            } | undefined;
        } | undefined;
        variant?: boolean | undefined;
        visibility: "apiOnly" | "hidden" | "readOnly" | "readWrite";
    }[];
    groups?: {
        apiId: string;
        collapsed?: boolean | undefined;
        description?: string | undefined;
        displayName: string;
        id: string;
        kind: "section" | "tab";
    }[] | undefined;
    hierarchical?: boolean | undefined;
    id: string;
    kind: "component" | "model" | "singleton";
    pluralApiId: string;
    titleFieldId?: string | undefined;
    variants?: boolean | undefined;
}, {
    id: import("convex/values").VString<string, "required">;
    apiId: import("convex/values").VString<string, "required">;
    pluralApiId: import("convex/values").VString<string, "required">;
    displayName: import("convex/values").VString<string, "required">;
    description: import("convex/values").VString<string | undefined, "optional">;
    kind: import("convex/values").VUnion<"component" | "model" | "singleton", [import("convex/values").VLiteral<"model", "required">, import("convex/values").VLiteral<"singleton", "required">, import("convex/values").VLiteral<"component", "required">], "required", never>;
    fields: import("convex/values").VArray<{
        aiInstructions?: string | undefined;
        apiId: string;
        config?: {
            allowAssetEmbeds?: boolean | undefined;
            allowedComponentIds?: string[] | undefined;
            allowedMimeTypes?: string[] | undefined;
            allowedModelIds?: string[] | undefined;
            assetRules?: {
                aspectRatio?: string | undefined;
                maxBytes?: number | undefined;
                maxHeight?: number | undefined;
                maxWidth?: number | undefined;
                minBytes?: number | undefined;
                minHeight?: number | undefined;
                minWidth?: number | undefined;
            } | undefined;
            codeLanguage?: string | undefined;
            enumerationId?: string | undefined;
            inverseOf?: {
                fieldId: string;
                modelId: string;
            } | undefined;
            jsonSchema?: string | undefined;
            leafOnly?: boolean | undefined;
            remoteRequest?: {
                body?: string | undefined;
                method?: "GET" | "POST" | undefined;
                path?: string | undefined;
                query?: string | undefined;
                resultPath?: string | undefined;
                variables?: string | undefined;
            } | undefined;
            remoteSourceId?: string | undefined;
            remoteType?: string | undefined;
            requiredWhen?: {
                match: "all" | "any";
                rules: {
                    fieldId: string;
                    op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                    value?: any;
                }[];
            } | undefined;
            rootTermId?: string | undefined;
            showWhen?: {
                match: "all" | "any";
                rules: {
                    fieldId: string;
                    op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                    value?: any;
                }[];
            } | undefined;
            slugSourceFieldId?: string | undefined;
            slugTemplate?: string | undefined;
            stega?: boolean | undefined;
            taxonomyId?: string | undefined;
        } | undefined;
        deprecated?: boolean | undefined;
        deprecationReason?: string | undefined;
        description?: string | undefined;
        displayName: string;
        filterable: boolean;
        groupId?: string | undefined;
        id: string;
        initialValue?: any;
        list: boolean;
        localized: boolean;
        placeholder?: string | undefined;
        required: boolean;
        searchable: boolean;
        type: "asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url";
        unique: boolean;
        validations?: {
            custom?: string[] | undefined;
            max?: number | undefined;
            maxItems?: number | undefined;
            maxLength?: number | undefined;
            min?: number | undefined;
            minItems?: number | undefined;
            minLength?: number | undefined;
            pattern?: {
                flags?: string | undefined;
                message?: string | undefined;
                regex: string;
            } | undefined;
        } | undefined;
        variant?: boolean | undefined;
        visibility: "apiOnly" | "hidden" | "readOnly" | "readWrite";
    }[], import("convex/values").VObject<{
        aiInstructions?: string | undefined;
        apiId: string;
        config?: {
            allowAssetEmbeds?: boolean | undefined;
            allowedComponentIds?: string[] | undefined;
            allowedMimeTypes?: string[] | undefined;
            allowedModelIds?: string[] | undefined;
            assetRules?: {
                aspectRatio?: string | undefined;
                maxBytes?: number | undefined;
                maxHeight?: number | undefined;
                maxWidth?: number | undefined;
                minBytes?: number | undefined;
                minHeight?: number | undefined;
                minWidth?: number | undefined;
            } | undefined;
            codeLanguage?: string | undefined;
            enumerationId?: string | undefined;
            inverseOf?: {
                fieldId: string;
                modelId: string;
            } | undefined;
            jsonSchema?: string | undefined;
            leafOnly?: boolean | undefined;
            remoteRequest?: {
                body?: string | undefined;
                method?: "GET" | "POST" | undefined;
                path?: string | undefined;
                query?: string | undefined;
                resultPath?: string | undefined;
                variables?: string | undefined;
            } | undefined;
            remoteSourceId?: string | undefined;
            remoteType?: string | undefined;
            requiredWhen?: {
                match: "all" | "any";
                rules: {
                    fieldId: string;
                    op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                    value?: any;
                }[];
            } | undefined;
            rootTermId?: string | undefined;
            showWhen?: {
                match: "all" | "any";
                rules: {
                    fieldId: string;
                    op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                    value?: any;
                }[];
            } | undefined;
            slugSourceFieldId?: string | undefined;
            slugTemplate?: string | undefined;
            stega?: boolean | undefined;
            taxonomyId?: string | undefined;
        } | undefined;
        deprecated?: boolean | undefined;
        deprecationReason?: string | undefined;
        description?: string | undefined;
        displayName: string;
        filterable: boolean;
        groupId?: string | undefined;
        id: string;
        initialValue?: any;
        list: boolean;
        localized: boolean;
        placeholder?: string | undefined;
        required: boolean;
        searchable: boolean;
        type: "asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url";
        unique: boolean;
        validations?: {
            custom?: string[] | undefined;
            max?: number | undefined;
            maxItems?: number | undefined;
            maxLength?: number | undefined;
            min?: number | undefined;
            minItems?: number | undefined;
            minLength?: number | undefined;
            pattern?: {
                flags?: string | undefined;
                message?: string | undefined;
                regex: string;
            } | undefined;
        } | undefined;
        variant?: boolean | undefined;
        visibility: "apiOnly" | "hidden" | "readOnly" | "readWrite";
    }, {
        id: import("convex/values").VString<string, "required">;
        apiId: import("convex/values").VString<string, "required">;
        displayName: import("convex/values").VString<string, "required">;
        description: import("convex/values").VString<string | undefined, "optional">;
        /** FS-06: the hint the Studio shows in the empty input. */
        placeholder: import("convex/values").VString<string | undefined, "optional">;
        /**
         * FS-06: what AI Assist and content agents are told about the field; they fall back to the
         * description (the editors' help text) when it's absent.
         */
        aiInstructions: import("convex/values").VString<string | undefined, "optional">;
        /**
         * FS-08: the field is on its way out. The GraphQL field gets `@deprecated(reason:)`, OpenAPI
         * `deprecated: true`, and the Studio warns about it. Absent when false.
         */
        deprecated: import("convex/values").VBoolean<boolean | undefined, "optional">;
        /** FS-08: why, and what to use instead; only on deprecated fields. */
        deprecationReason: import("convex/values").VString<string | undefined, "optional">;
        type: import("convex/values").VUnion<"asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url", import("convex/values").VLiteral<"asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url", "required">[], "required", never>;
        list: import("convex/values").VBoolean<boolean, "required">;
        required: import("convex/values").VBoolean<boolean, "required">;
        unique: import("convex/values").VBoolean<boolean, "required">;
        localized: import("convex/values").VBoolean<boolean, "required">;
        visibility: import("convex/values").VUnion<"apiOnly" | "hidden" | "readOnly" | "readWrite", [import("convex/values").VLiteral<"readWrite", "required">, import("convex/values").VLiteral<"readOnly", "required">, import("convex/values").VLiteral<"hidden", "required">, import("convex/values").VLiteral<"apiOnly", "required">], "required", never>;
        filterable: import("convex/values").VBoolean<boolean, "required">;
        searchable: import("convex/values").VBoolean<boolean, "required">;
        initialValue: import("convex/values").VAny<any, "optional", string>;
        validations: import("convex/values").VObject<{
            custom?: string[] | undefined;
            max?: number | undefined;
            maxItems?: number | undefined;
            maxLength?: number | undefined;
            min?: number | undefined;
            minItems?: number | undefined;
            minLength?: number | undefined;
            pattern?: {
                flags?: string | undefined;
                message?: string | undefined;
                regex: string;
            } | undefined;
        } | undefined, {
            minLength: import("convex/values").VFloat64<number | undefined, "optional">;
            maxLength: import("convex/values").VFloat64<number | undefined, "optional">;
            min: import("convex/values").VFloat64<number | undefined, "optional">;
            max: import("convex/values").VFloat64<number | undefined, "optional">;
            minItems: import("convex/values").VFloat64<number | undefined, "optional">;
            maxItems: import("convex/values").VFloat64<number | undefined, "optional">;
            pattern: import("convex/values").VObject<{
                flags?: string | undefined;
                message?: string | undefined;
                regex: string;
            } | undefined, {
                regex: import("convex/values").VString<string, "required">;
                flags: import("convex/values").VString<string | undefined, "optional">;
                message: import("convex/values").VString<string | undefined, "optional">;
            }, "optional", "flags" | "message" | "regex">;
            /**
             * FS-07: custom validators (`cvl_…`, docs/CUSTOM-VALIDATORS.md) the value must pass, run in
             * the server's sandbox on save and/or publish as each validator says.
             */
            custom: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
        }, "optional", "custom" | "max" | "maxItems" | "maxLength" | "min" | "minItems" | "minLength" | "pattern" | "pattern.flags" | "pattern.message" | "pattern.regex">;
        config: import("convex/values").VObject<{
            allowAssetEmbeds?: boolean | undefined;
            allowedComponentIds?: string[] | undefined;
            allowedMimeTypes?: string[] | undefined;
            allowedModelIds?: string[] | undefined;
            assetRules?: {
                aspectRatio?: string | undefined;
                maxBytes?: number | undefined;
                maxHeight?: number | undefined;
                maxWidth?: number | undefined;
                minBytes?: number | undefined;
                minHeight?: number | undefined;
                minWidth?: number | undefined;
            } | undefined;
            codeLanguage?: string | undefined;
            enumerationId?: string | undefined;
            inverseOf?: {
                fieldId: string;
                modelId: string;
            } | undefined;
            jsonSchema?: string | undefined;
            leafOnly?: boolean | undefined;
            remoteRequest?: {
                body?: string | undefined;
                method?: "GET" | "POST" | undefined;
                path?: string | undefined;
                query?: string | undefined;
                resultPath?: string | undefined;
                variables?: string | undefined;
            } | undefined;
            remoteSourceId?: string | undefined;
            remoteType?: string | undefined;
            requiredWhen?: {
                match: "all" | "any";
                rules: {
                    fieldId: string;
                    op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                    value?: any;
                }[];
            } | undefined;
            rootTermId?: string | undefined;
            showWhen?: {
                match: "all" | "any";
                rules: {
                    fieldId: string;
                    op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                    value?: any;
                }[];
            } | undefined;
            slugSourceFieldId?: string | undefined;
            slugTemplate?: string | undefined;
            stega?: boolean | undefined;
            taxonomyId?: string | undefined;
        } | undefined, {
            allowedModelIds: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
            /**
             * Two-way references (MOD-06, inverse.ts): this reference field is the inverse of another
             * model's reference field (the owning side, by stable ids). It stores nothing: its value is
             * the entries whose owning field points at the entry. `allowedModelIds` is the owning model.
             */
            inverseOf: import("convex/values").VObject<{
                fieldId: string;
                modelId: string;
            } | undefined, {
                modelId: import("convex/values").VString<string, "required">;
                fieldId: import("convex/values").VString<string, "required">;
            }, "optional", "fieldId" | "modelId">;
            allowedComponentIds: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
            enumerationId: import("convex/values").VString<string | undefined, "optional">;
            slugSourceFieldId: import("convex/values").VString<string | undefined, "optional">;
            /**
             * Slug fields (FT-04, slugTemplate.ts): the slug is built from other fields, by field id, like
             * `{fld_a.fld_b}/{fld_c}`; a dotted path reads a field of the entry a single reference points
             * to. Used instead of `slugSourceFieldId`.
             */
            slugTemplate: import("convex/values").VString<string | undefined, "optional">;
            /**
             * JSON fields (FT-09): a JSON Schema (as JSON text, since Convex keys can't start with `$`) the
             * value must match, on every write.
             */
            jsonSchema: import("convex/values").VString<string | undefined, "optional">;
            /** Code fields (FT-19): the language, one of CODE_LANGUAGES; absent: plaintext. */
            codeLanguage: import("convex/values").VString<string | undefined, "optional">;
            /** Asset fields: size and dimension rules for the file. */
            assetRules: import("convex/values").VObject<{
                aspectRatio?: string | undefined;
                maxBytes?: number | undefined;
                maxHeight?: number | undefined;
                maxWidth?: number | undefined;
                minBytes?: number | undefined;
                minHeight?: number | undefined;
                minWidth?: number | undefined;
            } | undefined, {
                minBytes: import("convex/values").VFloat64<number | undefined, "optional">;
                maxBytes: import("convex/values").VFloat64<number | undefined, "optional">;
                minWidth: import("convex/values").VFloat64<number | undefined, "optional">;
                maxWidth: import("convex/values").VFloat64<number | undefined, "optional">;
                minHeight: import("convex/values").VFloat64<number | undefined, "optional">;
                maxHeight: import("convex/values").VFloat64<number | undefined, "optional">;
                aspectRatio: import("convex/values").VString<string | undefined, "optional">;
            }, "optional", "aspectRatio" | "maxBytes" | "maxHeight" | "maxWidth" | "minBytes" | "minHeight" | "minWidth">;
            /** Conditional fields: the field shows in the editor (and is validated) only when this holds. */
            showWhen: import("convex/values").VObject<{
                match: "all" | "any";
                rules: {
                    fieldId: string;
                    op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                    value?: any;
                }[];
            } | undefined, {
                match: import("convex/values").VUnion<"all" | "any", [import("convex/values").VLiteral<"all", "required">, import("convex/values").VLiteral<"any", "required">], "required", never>;
                rules: import("convex/values").VArray<{
                    fieldId: string;
                    op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                    value?: any;
                }[], import("convex/values").VObject<{
                    fieldId: string;
                    op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                    value?: any;
                }, {
                    fieldId: import("convex/values").VString<string, "required">;
                    op: import("convex/values").VUnion<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", import("convex/values").VLiteral<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", "required">[], "required", never>;
                    /** `eq`/`not`: one value; `in`: a list of values; absent for `isEmpty`/`isNotEmpty`. */
                    value: import("convex/values").VAny<any, "optional", string>;
                }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
            }, "optional", "match" | "rules">;
            /** Conditional fields: the field is required to publish when this holds (and it's shown). */
            requiredWhen: import("convex/values").VObject<{
                match: "all" | "any";
                rules: {
                    fieldId: string;
                    op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                    value?: any;
                }[];
            } | undefined, {
                match: import("convex/values").VUnion<"all" | "any", [import("convex/values").VLiteral<"all", "required">, import("convex/values").VLiteral<"any", "required">], "required", never>;
                rules: import("convex/values").VArray<{
                    fieldId: string;
                    op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                    value?: any;
                }[], import("convex/values").VObject<{
                    fieldId: string;
                    op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                    value?: any;
                }, {
                    fieldId: import("convex/values").VString<string, "required">;
                    op: import("convex/values").VUnion<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", import("convex/values").VLiteral<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", "required">[], "required", never>;
                    /** `eq`/`not`: one value; `in`: a list of values; absent for `isEmpty`/`isNotEmpty`. */
                    value: import("convex/values").VAny<any, "optional", string>;
                }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
            }, "optional", "match" | "rules">;
            /**
             * Asset fields: MIME types an asset may have, exact or with a wildcard subtype (`image/*`).
             * Rich text fields with `allowAssetEmbeds`: the file types embedded assets may have.
             */
            allowedMimeTypes: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
            /** Rich text fields: assets of the library may be embedded (docs/RICH-TEXT.md). */
            allowAssetEmbeds: import("convex/values").VBoolean<boolean | undefined, "optional">;
            /** Taxonomy fields: the taxonomy (`tax_…`) whose terms the field takes. */
            taxonomyId: import("convex/values").VString<string | undefined, "optional">;
            /** Taxonomy fields: only terms without children may be picked. */
            leafOnly: import("convex/values").VBoolean<boolean | undefined, "optional">;
            /** Taxonomy fields: only this term (`trm_…`) and its descendants may be picked. */
            rootTermId: import("convex/values").VString<string | undefined, "optional">;
            /** Remote and external reference fields: the remote source's stable id (`rsc_…`). */
            remoteSourceId: import("convex/values").VString<string | undefined, "optional">;
            /** Remote and external reference fields: the source's SDL type (without its type prefix). */
            remoteType: import("convex/values").VString<string | undefined, "optional">;
            /** Remote fields: what to ask the source, templated with `{{doc.<apiId>}}` and `{{locale}}`. */
            remoteRequest: import("convex/values").VObject<{
                body?: string | undefined;
                method?: "GET" | "POST" | undefined;
                path?: string | undefined;
                query?: string | undefined;
                resultPath?: string | undefined;
                variables?: string | undefined;
            } | undefined, {
                method: import("convex/values").VUnion<"GET" | "POST" | undefined, [import("convex/values").VLiteral<"GET", "required">, import("convex/values").VLiteral<"POST", "required">], "optional", never>;
                path: import("convex/values").VString<string | undefined, "optional">;
                body: import("convex/values").VString<string | undefined, "optional">;
                query: import("convex/values").VString<string | undefined, "optional">;
                variables: import("convex/values").VString<string | undefined, "optional">;
                resultPath: import("convex/values").VString<string | undefined, "optional">;
            }, "optional", "body" | "method" | "path" | "query" | "resultPath" | "variables">;
            /**
             * Text fields: `false` keeps the field's values free of stega in preview reads (visual
             * editing, docs/VISUAL-EDITING.md), e.g. text used as an id or in markup attributes.
             */
            stega: import("convex/values").VBoolean<boolean | undefined, "optional">;
        }, "optional", "allowAssetEmbeds" | "allowedComponentIds" | "allowedMimeTypes" | "allowedModelIds" | "assetRules" | "assetRules.aspectRatio" | "assetRules.maxBytes" | "assetRules.maxHeight" | "assetRules.maxWidth" | "assetRules.minBytes" | "assetRules.minHeight" | "assetRules.minWidth" | "codeLanguage" | "enumerationId" | "inverseOf" | "inverseOf.fieldId" | "inverseOf.modelId" | "jsonSchema" | "leafOnly" | "remoteRequest" | "remoteRequest.body" | "remoteRequest.method" | "remoteRequest.path" | "remoteRequest.query" | "remoteRequest.resultPath" | "remoteRequest.variables" | "remoteSourceId" | "remoteType" | "requiredWhen" | "requiredWhen.match" | "requiredWhen.rules" | "rootTermId" | "showWhen" | "showWhen.match" | "showWhen.rules" | "slugSourceFieldId" | "slugTemplate" | "stega" | "taxonomyId">;
        /** The id of the model's field group this field sits in; absent means ungrouped. */
        groupId: import("convex/values").VString<string | undefined, "optional">;
        /**
         * Variants (PERS-01, docs/VARIANTS.md): the field's value can differ per variant of an entry.
         * Only in models with `variants`; absent when false.
         */
        variant: import("convex/values").VBoolean<boolean | undefined, "optional">;
    }, "required", "aiInstructions" | "apiId" | "config" | "config.allowAssetEmbeds" | "config.allowedComponentIds" | "config.allowedMimeTypes" | "config.allowedModelIds" | "config.assetRules" | "config.assetRules.aspectRatio" | "config.assetRules.maxBytes" | "config.assetRules.maxHeight" | "config.assetRules.maxWidth" | "config.assetRules.minBytes" | "config.assetRules.minHeight" | "config.assetRules.minWidth" | "config.codeLanguage" | "config.enumerationId" | "config.inverseOf" | "config.inverseOf.fieldId" | "config.inverseOf.modelId" | "config.jsonSchema" | "config.leafOnly" | "config.remoteRequest" | "config.remoteRequest.body" | "config.remoteRequest.method" | "config.remoteRequest.path" | "config.remoteRequest.query" | "config.remoteRequest.resultPath" | "config.remoteRequest.variables" | "config.remoteSourceId" | "config.remoteType" | "config.requiredWhen" | "config.requiredWhen.match" | "config.requiredWhen.rules" | "config.rootTermId" | "config.showWhen" | "config.showWhen.match" | "config.showWhen.rules" | "config.slugSourceFieldId" | "config.slugTemplate" | "config.stega" | "config.taxonomyId" | "deprecated" | "deprecationReason" | "description" | "displayName" | "filterable" | "groupId" | "id" | "initialValue" | "list" | "localized" | "placeholder" | "required" | "searchable" | "type" | "unique" | "validations" | "validations.custom" | "validations.max" | "validations.maxItems" | "validations.maxLength" | "validations.min" | "validations.minItems" | "validations.minLength" | "validations.pattern" | "validations.pattern.flags" | "validations.pattern.message" | "validations.pattern.regex" | "variant" | "visibility" | `initialValue.${string}`>, "required">;
    titleFieldId: import("convex/values").VString<string | undefined, "optional">;
    /** Ordered field groups; absent when the model has none (never an empty array). */
    groups: import("convex/values").VArray<{
        apiId: string;
        collapsed?: boolean | undefined;
        description?: string | undefined;
        displayName: string;
        id: string;
        kind: "section" | "tab";
    }[] | undefined, import("convex/values").VObject<{
        apiId: string;
        collapsed?: boolean | undefined;
        description?: string | undefined;
        displayName: string;
        id: string;
        kind: "section" | "tab";
    }, {
        id: import("convex/values").VString<string, "required">;
        apiId: import("convex/values").VString<string, "required">;
        displayName: import("convex/values").VString<string, "required">;
        kind: import("convex/values").VUnion<"section" | "tab", [import("convex/values").VLiteral<"tab", "required">, import("convex/values").VLiteral<"section", "required">], "required", never>;
        description: import("convex/values").VString<string | undefined, "optional">;
        /** Sections only: start collapsed in the editor. */
        collapsed: import("convex/values").VBoolean<boolean | undefined, "optional">;
    }, "required", "apiId" | "collapsed" | "description" | "displayName" | "id" | "kind">, "optional">;
    /**
     * Hierarchies (MOD-16): entries get an optional parent entry of the same model and an order
     * among siblings. Absent when false.
     */
    hierarchical: import("convex/values").VBoolean<boolean | undefined, "optional">;
    /**
     * Variants (PERS-01, docs/VARIANTS.md): entries can have variants for segments, which override
     * the fields marked `variant`. Absent when false.
     */
    variants: import("convex/values").VBoolean<boolean | undefined, "optional">;
}, "required", "apiId" | "description" | "displayName" | "fields" | "groups" | "hierarchical" | "id" | "kind" | "pluralApiId" | "titleFieldId" | "variants">;
export declare const enumerationValueV: import("convex/values").VObject<{
    apiId: string;
    displayName: string;
    id: string;
}, {
    id: import("convex/values").VString<string, "required">;
    apiId: import("convex/values").VString<string, "required">;
    displayName: import("convex/values").VString<string, "required">;
}, "required", "apiId" | "displayName" | "id">;
export declare const enumerationDefV: import("convex/values").VObject<{
    apiId: string;
    displayName: string;
    id: string;
    values: {
        apiId: string;
        displayName: string;
        id: string;
    }[];
}, {
    id: import("convex/values").VString<string, "required">;
    apiId: import("convex/values").VString<string, "required">;
    displayName: import("convex/values").VString<string, "required">;
    values: import("convex/values").VArray<{
        apiId: string;
        displayName: string;
        id: string;
    }[], import("convex/values").VObject<{
        apiId: string;
        displayName: string;
        id: string;
    }, {
        id: import("convex/values").VString<string, "required">;
        apiId: import("convex/values").VString<string, "required">;
        displayName: import("convex/values").VString<string, "required">;
    }, "required", "apiId" | "displayName" | "id">, "required">;
}, "required", "apiId" | "displayName" | "id" | "values">;
/**
 * A taxonomy (MOD-07): a named tree of terms. The definition is schema (ops, diffs, schema as
 * code); its terms are content-like data managed separately (docs/TAXONOMIES.md).
 */
export declare const taxonomyDefV: import("convex/values").VObject<{
    apiId: string;
    description?: string | undefined;
    displayName: string;
    id: string;
}, {
    id: import("convex/values").VString<string, "required">;
    apiId: import("convex/values").VString<string, "required">;
    displayName: import("convex/values").VString<string, "required">;
    description: import("convex/values").VString<string | undefined, "optional">;
}, "required", "apiId" | "description" | "displayName" | "id">;
export declare const schemaSnapshotV: import("convex/values").VObject<{
    enumerations: {
        apiId: string;
        displayName: string;
        id: string;
        values: {
            apiId: string;
            displayName: string;
            id: string;
        }[];
    }[];
    models: {
        apiId: string;
        description?: string | undefined;
        displayName: string;
        fields: {
            aiInstructions?: string | undefined;
            apiId: string;
            config?: {
                allowAssetEmbeds?: boolean | undefined;
                allowedComponentIds?: string[] | undefined;
                allowedMimeTypes?: string[] | undefined;
                allowedModelIds?: string[] | undefined;
                assetRules?: {
                    aspectRatio?: string | undefined;
                    maxBytes?: number | undefined;
                    maxHeight?: number | undefined;
                    maxWidth?: number | undefined;
                    minBytes?: number | undefined;
                    minHeight?: number | undefined;
                    minWidth?: number | undefined;
                } | undefined;
                codeLanguage?: string | undefined;
                enumerationId?: string | undefined;
                inverseOf?: {
                    fieldId: string;
                    modelId: string;
                } | undefined;
                jsonSchema?: string | undefined;
                leafOnly?: boolean | undefined;
                remoteRequest?: {
                    body?: string | undefined;
                    method?: "GET" | "POST" | undefined;
                    path?: string | undefined;
                    query?: string | undefined;
                    resultPath?: string | undefined;
                    variables?: string | undefined;
                } | undefined;
                remoteSourceId?: string | undefined;
                remoteType?: string | undefined;
                requiredWhen?: {
                    match: "all" | "any";
                    rules: {
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }[];
                } | undefined;
                rootTermId?: string | undefined;
                showWhen?: {
                    match: "all" | "any";
                    rules: {
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }[];
                } | undefined;
                slugSourceFieldId?: string | undefined;
                slugTemplate?: string | undefined;
                stega?: boolean | undefined;
                taxonomyId?: string | undefined;
            } | undefined;
            deprecated?: boolean | undefined;
            deprecationReason?: string | undefined;
            description?: string | undefined;
            displayName: string;
            filterable: boolean;
            groupId?: string | undefined;
            id: string;
            initialValue?: any;
            list: boolean;
            localized: boolean;
            placeholder?: string | undefined;
            required: boolean;
            searchable: boolean;
            type: "asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url";
            unique: boolean;
            validations?: {
                custom?: string[] | undefined;
                max?: number | undefined;
                maxItems?: number | undefined;
                maxLength?: number | undefined;
                min?: number | undefined;
                minItems?: number | undefined;
                minLength?: number | undefined;
                pattern?: {
                    flags?: string | undefined;
                    message?: string | undefined;
                    regex: string;
                } | undefined;
            } | undefined;
            variant?: boolean | undefined;
            visibility: "apiOnly" | "hidden" | "readOnly" | "readWrite";
        }[];
        groups?: {
            apiId: string;
            collapsed?: boolean | undefined;
            description?: string | undefined;
            displayName: string;
            id: string;
            kind: "section" | "tab";
        }[] | undefined;
        hierarchical?: boolean | undefined;
        id: string;
        kind: "component" | "model" | "singleton";
        pluralApiId: string;
        titleFieldId?: string | undefined;
        variants?: boolean | undefined;
    }[];
    taxonomies?: {
        apiId: string;
        description?: string | undefined;
        displayName: string;
        id: string;
    }[] | undefined;
}, {
    models: import("convex/values").VArray<{
        apiId: string;
        description?: string | undefined;
        displayName: string;
        fields: {
            aiInstructions?: string | undefined;
            apiId: string;
            config?: {
                allowAssetEmbeds?: boolean | undefined;
                allowedComponentIds?: string[] | undefined;
                allowedMimeTypes?: string[] | undefined;
                allowedModelIds?: string[] | undefined;
                assetRules?: {
                    aspectRatio?: string | undefined;
                    maxBytes?: number | undefined;
                    maxHeight?: number | undefined;
                    maxWidth?: number | undefined;
                    minBytes?: number | undefined;
                    minHeight?: number | undefined;
                    minWidth?: number | undefined;
                } | undefined;
                codeLanguage?: string | undefined;
                enumerationId?: string | undefined;
                inverseOf?: {
                    fieldId: string;
                    modelId: string;
                } | undefined;
                jsonSchema?: string | undefined;
                leafOnly?: boolean | undefined;
                remoteRequest?: {
                    body?: string | undefined;
                    method?: "GET" | "POST" | undefined;
                    path?: string | undefined;
                    query?: string | undefined;
                    resultPath?: string | undefined;
                    variables?: string | undefined;
                } | undefined;
                remoteSourceId?: string | undefined;
                remoteType?: string | undefined;
                requiredWhen?: {
                    match: "all" | "any";
                    rules: {
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }[];
                } | undefined;
                rootTermId?: string | undefined;
                showWhen?: {
                    match: "all" | "any";
                    rules: {
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }[];
                } | undefined;
                slugSourceFieldId?: string | undefined;
                slugTemplate?: string | undefined;
                stega?: boolean | undefined;
                taxonomyId?: string | undefined;
            } | undefined;
            deprecated?: boolean | undefined;
            deprecationReason?: string | undefined;
            description?: string | undefined;
            displayName: string;
            filterable: boolean;
            groupId?: string | undefined;
            id: string;
            initialValue?: any;
            list: boolean;
            localized: boolean;
            placeholder?: string | undefined;
            required: boolean;
            searchable: boolean;
            type: "asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url";
            unique: boolean;
            validations?: {
                custom?: string[] | undefined;
                max?: number | undefined;
                maxItems?: number | undefined;
                maxLength?: number | undefined;
                min?: number | undefined;
                minItems?: number | undefined;
                minLength?: number | undefined;
                pattern?: {
                    flags?: string | undefined;
                    message?: string | undefined;
                    regex: string;
                } | undefined;
            } | undefined;
            variant?: boolean | undefined;
            visibility: "apiOnly" | "hidden" | "readOnly" | "readWrite";
        }[];
        groups?: {
            apiId: string;
            collapsed?: boolean | undefined;
            description?: string | undefined;
            displayName: string;
            id: string;
            kind: "section" | "tab";
        }[] | undefined;
        hierarchical?: boolean | undefined;
        id: string;
        kind: "component" | "model" | "singleton";
        pluralApiId: string;
        titleFieldId?: string | undefined;
        variants?: boolean | undefined;
    }[], import("convex/values").VObject<{
        apiId: string;
        description?: string | undefined;
        displayName: string;
        fields: {
            aiInstructions?: string | undefined;
            apiId: string;
            config?: {
                allowAssetEmbeds?: boolean | undefined;
                allowedComponentIds?: string[] | undefined;
                allowedMimeTypes?: string[] | undefined;
                allowedModelIds?: string[] | undefined;
                assetRules?: {
                    aspectRatio?: string | undefined;
                    maxBytes?: number | undefined;
                    maxHeight?: number | undefined;
                    maxWidth?: number | undefined;
                    minBytes?: number | undefined;
                    minHeight?: number | undefined;
                    minWidth?: number | undefined;
                } | undefined;
                codeLanguage?: string | undefined;
                enumerationId?: string | undefined;
                inverseOf?: {
                    fieldId: string;
                    modelId: string;
                } | undefined;
                jsonSchema?: string | undefined;
                leafOnly?: boolean | undefined;
                remoteRequest?: {
                    body?: string | undefined;
                    method?: "GET" | "POST" | undefined;
                    path?: string | undefined;
                    query?: string | undefined;
                    resultPath?: string | undefined;
                    variables?: string | undefined;
                } | undefined;
                remoteSourceId?: string | undefined;
                remoteType?: string | undefined;
                requiredWhen?: {
                    match: "all" | "any";
                    rules: {
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }[];
                } | undefined;
                rootTermId?: string | undefined;
                showWhen?: {
                    match: "all" | "any";
                    rules: {
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }[];
                } | undefined;
                slugSourceFieldId?: string | undefined;
                slugTemplate?: string | undefined;
                stega?: boolean | undefined;
                taxonomyId?: string | undefined;
            } | undefined;
            deprecated?: boolean | undefined;
            deprecationReason?: string | undefined;
            description?: string | undefined;
            displayName: string;
            filterable: boolean;
            groupId?: string | undefined;
            id: string;
            initialValue?: any;
            list: boolean;
            localized: boolean;
            placeholder?: string | undefined;
            required: boolean;
            searchable: boolean;
            type: "asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url";
            unique: boolean;
            validations?: {
                custom?: string[] | undefined;
                max?: number | undefined;
                maxItems?: number | undefined;
                maxLength?: number | undefined;
                min?: number | undefined;
                minItems?: number | undefined;
                minLength?: number | undefined;
                pattern?: {
                    flags?: string | undefined;
                    message?: string | undefined;
                    regex: string;
                } | undefined;
            } | undefined;
            variant?: boolean | undefined;
            visibility: "apiOnly" | "hidden" | "readOnly" | "readWrite";
        }[];
        groups?: {
            apiId: string;
            collapsed?: boolean | undefined;
            description?: string | undefined;
            displayName: string;
            id: string;
            kind: "section" | "tab";
        }[] | undefined;
        hierarchical?: boolean | undefined;
        id: string;
        kind: "component" | "model" | "singleton";
        pluralApiId: string;
        titleFieldId?: string | undefined;
        variants?: boolean | undefined;
    }, {
        id: import("convex/values").VString<string, "required">;
        apiId: import("convex/values").VString<string, "required">;
        pluralApiId: import("convex/values").VString<string, "required">;
        displayName: import("convex/values").VString<string, "required">;
        description: import("convex/values").VString<string | undefined, "optional">;
        kind: import("convex/values").VUnion<"component" | "model" | "singleton", [import("convex/values").VLiteral<"model", "required">, import("convex/values").VLiteral<"singleton", "required">, import("convex/values").VLiteral<"component", "required">], "required", never>;
        fields: import("convex/values").VArray<{
            aiInstructions?: string | undefined;
            apiId: string;
            config?: {
                allowAssetEmbeds?: boolean | undefined;
                allowedComponentIds?: string[] | undefined;
                allowedMimeTypes?: string[] | undefined;
                allowedModelIds?: string[] | undefined;
                assetRules?: {
                    aspectRatio?: string | undefined;
                    maxBytes?: number | undefined;
                    maxHeight?: number | undefined;
                    maxWidth?: number | undefined;
                    minBytes?: number | undefined;
                    minHeight?: number | undefined;
                    minWidth?: number | undefined;
                } | undefined;
                codeLanguage?: string | undefined;
                enumerationId?: string | undefined;
                inverseOf?: {
                    fieldId: string;
                    modelId: string;
                } | undefined;
                jsonSchema?: string | undefined;
                leafOnly?: boolean | undefined;
                remoteRequest?: {
                    body?: string | undefined;
                    method?: "GET" | "POST" | undefined;
                    path?: string | undefined;
                    query?: string | undefined;
                    resultPath?: string | undefined;
                    variables?: string | undefined;
                } | undefined;
                remoteSourceId?: string | undefined;
                remoteType?: string | undefined;
                requiredWhen?: {
                    match: "all" | "any";
                    rules: {
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }[];
                } | undefined;
                rootTermId?: string | undefined;
                showWhen?: {
                    match: "all" | "any";
                    rules: {
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }[];
                } | undefined;
                slugSourceFieldId?: string | undefined;
                slugTemplate?: string | undefined;
                stega?: boolean | undefined;
                taxonomyId?: string | undefined;
            } | undefined;
            deprecated?: boolean | undefined;
            deprecationReason?: string | undefined;
            description?: string | undefined;
            displayName: string;
            filterable: boolean;
            groupId?: string | undefined;
            id: string;
            initialValue?: any;
            list: boolean;
            localized: boolean;
            placeholder?: string | undefined;
            required: boolean;
            searchable: boolean;
            type: "asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url";
            unique: boolean;
            validations?: {
                custom?: string[] | undefined;
                max?: number | undefined;
                maxItems?: number | undefined;
                maxLength?: number | undefined;
                min?: number | undefined;
                minItems?: number | undefined;
                minLength?: number | undefined;
                pattern?: {
                    flags?: string | undefined;
                    message?: string | undefined;
                    regex: string;
                } | undefined;
            } | undefined;
            variant?: boolean | undefined;
            visibility: "apiOnly" | "hidden" | "readOnly" | "readWrite";
        }[], import("convex/values").VObject<{
            aiInstructions?: string | undefined;
            apiId: string;
            config?: {
                allowAssetEmbeds?: boolean | undefined;
                allowedComponentIds?: string[] | undefined;
                allowedMimeTypes?: string[] | undefined;
                allowedModelIds?: string[] | undefined;
                assetRules?: {
                    aspectRatio?: string | undefined;
                    maxBytes?: number | undefined;
                    maxHeight?: number | undefined;
                    maxWidth?: number | undefined;
                    minBytes?: number | undefined;
                    minHeight?: number | undefined;
                    minWidth?: number | undefined;
                } | undefined;
                codeLanguage?: string | undefined;
                enumerationId?: string | undefined;
                inverseOf?: {
                    fieldId: string;
                    modelId: string;
                } | undefined;
                jsonSchema?: string | undefined;
                leafOnly?: boolean | undefined;
                remoteRequest?: {
                    body?: string | undefined;
                    method?: "GET" | "POST" | undefined;
                    path?: string | undefined;
                    query?: string | undefined;
                    resultPath?: string | undefined;
                    variables?: string | undefined;
                } | undefined;
                remoteSourceId?: string | undefined;
                remoteType?: string | undefined;
                requiredWhen?: {
                    match: "all" | "any";
                    rules: {
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }[];
                } | undefined;
                rootTermId?: string | undefined;
                showWhen?: {
                    match: "all" | "any";
                    rules: {
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }[];
                } | undefined;
                slugSourceFieldId?: string | undefined;
                slugTemplate?: string | undefined;
                stega?: boolean | undefined;
                taxonomyId?: string | undefined;
            } | undefined;
            deprecated?: boolean | undefined;
            deprecationReason?: string | undefined;
            description?: string | undefined;
            displayName: string;
            filterable: boolean;
            groupId?: string | undefined;
            id: string;
            initialValue?: any;
            list: boolean;
            localized: boolean;
            placeholder?: string | undefined;
            required: boolean;
            searchable: boolean;
            type: "asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url";
            unique: boolean;
            validations?: {
                custom?: string[] | undefined;
                max?: number | undefined;
                maxItems?: number | undefined;
                maxLength?: number | undefined;
                min?: number | undefined;
                minItems?: number | undefined;
                minLength?: number | undefined;
                pattern?: {
                    flags?: string | undefined;
                    message?: string | undefined;
                    regex: string;
                } | undefined;
            } | undefined;
            variant?: boolean | undefined;
            visibility: "apiOnly" | "hidden" | "readOnly" | "readWrite";
        }, {
            id: import("convex/values").VString<string, "required">;
            apiId: import("convex/values").VString<string, "required">;
            displayName: import("convex/values").VString<string, "required">;
            description: import("convex/values").VString<string | undefined, "optional">;
            /** FS-06: the hint the Studio shows in the empty input. */
            placeholder: import("convex/values").VString<string | undefined, "optional">;
            /**
             * FS-06: what AI Assist and content agents are told about the field; they fall back to the
             * description (the editors' help text) when it's absent.
             */
            aiInstructions: import("convex/values").VString<string | undefined, "optional">;
            /**
             * FS-08: the field is on its way out. The GraphQL field gets `@deprecated(reason:)`, OpenAPI
             * `deprecated: true`, and the Studio warns about it. Absent when false.
             */
            deprecated: import("convex/values").VBoolean<boolean | undefined, "optional">;
            /** FS-08: why, and what to use instead; only on deprecated fields. */
            deprecationReason: import("convex/values").VString<string | undefined, "optional">;
            type: import("convex/values").VUnion<"asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url", import("convex/values").VLiteral<"asset" | "boolean" | "code" | "color" | "component" | "date" | "datetime" | "email" | "enum" | "externalReference" | "float" | "int" | "json" | "location" | "markdown" | "reference" | "remote" | "richText" | "slug" | "string" | "taxonomy" | "text" | "url", "required">[], "required", never>;
            list: import("convex/values").VBoolean<boolean, "required">;
            required: import("convex/values").VBoolean<boolean, "required">;
            unique: import("convex/values").VBoolean<boolean, "required">;
            localized: import("convex/values").VBoolean<boolean, "required">;
            visibility: import("convex/values").VUnion<"apiOnly" | "hidden" | "readOnly" | "readWrite", [import("convex/values").VLiteral<"readWrite", "required">, import("convex/values").VLiteral<"readOnly", "required">, import("convex/values").VLiteral<"hidden", "required">, import("convex/values").VLiteral<"apiOnly", "required">], "required", never>;
            filterable: import("convex/values").VBoolean<boolean, "required">;
            searchable: import("convex/values").VBoolean<boolean, "required">;
            initialValue: import("convex/values").VAny<any, "optional", string>;
            validations: import("convex/values").VObject<{
                custom?: string[] | undefined;
                max?: number | undefined;
                maxItems?: number | undefined;
                maxLength?: number | undefined;
                min?: number | undefined;
                minItems?: number | undefined;
                minLength?: number | undefined;
                pattern?: {
                    flags?: string | undefined;
                    message?: string | undefined;
                    regex: string;
                } | undefined;
            } | undefined, {
                minLength: import("convex/values").VFloat64<number | undefined, "optional">;
                maxLength: import("convex/values").VFloat64<number | undefined, "optional">;
                min: import("convex/values").VFloat64<number | undefined, "optional">;
                max: import("convex/values").VFloat64<number | undefined, "optional">;
                minItems: import("convex/values").VFloat64<number | undefined, "optional">;
                maxItems: import("convex/values").VFloat64<number | undefined, "optional">;
                pattern: import("convex/values").VObject<{
                    flags?: string | undefined;
                    message?: string | undefined;
                    regex: string;
                } | undefined, {
                    regex: import("convex/values").VString<string, "required">;
                    flags: import("convex/values").VString<string | undefined, "optional">;
                    message: import("convex/values").VString<string | undefined, "optional">;
                }, "optional", "flags" | "message" | "regex">;
                /**
                 * FS-07: custom validators (`cvl_…`, docs/CUSTOM-VALIDATORS.md) the value must pass, run in
                 * the server's sandbox on save and/or publish as each validator says.
                 */
                custom: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
            }, "optional", "custom" | "max" | "maxItems" | "maxLength" | "min" | "minItems" | "minLength" | "pattern" | "pattern.flags" | "pattern.message" | "pattern.regex">;
            config: import("convex/values").VObject<{
                allowAssetEmbeds?: boolean | undefined;
                allowedComponentIds?: string[] | undefined;
                allowedMimeTypes?: string[] | undefined;
                allowedModelIds?: string[] | undefined;
                assetRules?: {
                    aspectRatio?: string | undefined;
                    maxBytes?: number | undefined;
                    maxHeight?: number | undefined;
                    maxWidth?: number | undefined;
                    minBytes?: number | undefined;
                    minHeight?: number | undefined;
                    minWidth?: number | undefined;
                } | undefined;
                codeLanguage?: string | undefined;
                enumerationId?: string | undefined;
                inverseOf?: {
                    fieldId: string;
                    modelId: string;
                } | undefined;
                jsonSchema?: string | undefined;
                leafOnly?: boolean | undefined;
                remoteRequest?: {
                    body?: string | undefined;
                    method?: "GET" | "POST" | undefined;
                    path?: string | undefined;
                    query?: string | undefined;
                    resultPath?: string | undefined;
                    variables?: string | undefined;
                } | undefined;
                remoteSourceId?: string | undefined;
                remoteType?: string | undefined;
                requiredWhen?: {
                    match: "all" | "any";
                    rules: {
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }[];
                } | undefined;
                rootTermId?: string | undefined;
                showWhen?: {
                    match: "all" | "any";
                    rules: {
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }[];
                } | undefined;
                slugSourceFieldId?: string | undefined;
                slugTemplate?: string | undefined;
                stega?: boolean | undefined;
                taxonomyId?: string | undefined;
            } | undefined, {
                allowedModelIds: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
                /**
                 * Two-way references (MOD-06, inverse.ts): this reference field is the inverse of another
                 * model's reference field (the owning side, by stable ids). It stores nothing: its value is
                 * the entries whose owning field points at the entry. `allowedModelIds` is the owning model.
                 */
                inverseOf: import("convex/values").VObject<{
                    fieldId: string;
                    modelId: string;
                } | undefined, {
                    modelId: import("convex/values").VString<string, "required">;
                    fieldId: import("convex/values").VString<string, "required">;
                }, "optional", "fieldId" | "modelId">;
                allowedComponentIds: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
                enumerationId: import("convex/values").VString<string | undefined, "optional">;
                slugSourceFieldId: import("convex/values").VString<string | undefined, "optional">;
                /**
                 * Slug fields (FT-04, slugTemplate.ts): the slug is built from other fields, by field id, like
                 * `{fld_a.fld_b}/{fld_c}`; a dotted path reads a field of the entry a single reference points
                 * to. Used instead of `slugSourceFieldId`.
                 */
                slugTemplate: import("convex/values").VString<string | undefined, "optional">;
                /**
                 * JSON fields (FT-09): a JSON Schema (as JSON text, since Convex keys can't start with `$`) the
                 * value must match, on every write.
                 */
                jsonSchema: import("convex/values").VString<string | undefined, "optional">;
                /** Code fields (FT-19): the language, one of CODE_LANGUAGES; absent: plaintext. */
                codeLanguage: import("convex/values").VString<string | undefined, "optional">;
                /** Asset fields: size and dimension rules for the file. */
                assetRules: import("convex/values").VObject<{
                    aspectRatio?: string | undefined;
                    maxBytes?: number | undefined;
                    maxHeight?: number | undefined;
                    maxWidth?: number | undefined;
                    minBytes?: number | undefined;
                    minHeight?: number | undefined;
                    minWidth?: number | undefined;
                } | undefined, {
                    minBytes: import("convex/values").VFloat64<number | undefined, "optional">;
                    maxBytes: import("convex/values").VFloat64<number | undefined, "optional">;
                    minWidth: import("convex/values").VFloat64<number | undefined, "optional">;
                    maxWidth: import("convex/values").VFloat64<number | undefined, "optional">;
                    minHeight: import("convex/values").VFloat64<number | undefined, "optional">;
                    maxHeight: import("convex/values").VFloat64<number | undefined, "optional">;
                    aspectRatio: import("convex/values").VString<string | undefined, "optional">;
                }, "optional", "aspectRatio" | "maxBytes" | "maxHeight" | "maxWidth" | "minBytes" | "minHeight" | "minWidth">;
                /** Conditional fields: the field shows in the editor (and is validated) only when this holds. */
                showWhen: import("convex/values").VObject<{
                    match: "all" | "any";
                    rules: {
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }[];
                } | undefined, {
                    match: import("convex/values").VUnion<"all" | "any", [import("convex/values").VLiteral<"all", "required">, import("convex/values").VLiteral<"any", "required">], "required", never>;
                    rules: import("convex/values").VArray<{
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }[], import("convex/values").VObject<{
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }, {
                        fieldId: import("convex/values").VString<string, "required">;
                        op: import("convex/values").VUnion<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", import("convex/values").VLiteral<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", "required">[], "required", never>;
                        /** `eq`/`not`: one value; `in`: a list of values; absent for `isEmpty`/`isNotEmpty`. */
                        value: import("convex/values").VAny<any, "optional", string>;
                    }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
                }, "optional", "match" | "rules">;
                /** Conditional fields: the field is required to publish when this holds (and it's shown). */
                requiredWhen: import("convex/values").VObject<{
                    match: "all" | "any";
                    rules: {
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }[];
                } | undefined, {
                    match: import("convex/values").VUnion<"all" | "any", [import("convex/values").VLiteral<"all", "required">, import("convex/values").VLiteral<"any", "required">], "required", never>;
                    rules: import("convex/values").VArray<{
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }[], import("convex/values").VObject<{
                        fieldId: string;
                        op: "eq" | "in" | "isEmpty" | "isNotEmpty" | "not";
                        value?: any;
                    }, {
                        fieldId: import("convex/values").VString<string, "required">;
                        op: import("convex/values").VUnion<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", import("convex/values").VLiteral<"eq" | "in" | "isEmpty" | "isNotEmpty" | "not", "required">[], "required", never>;
                        /** `eq`/`not`: one value; `in`: a list of values; absent for `isEmpty`/`isNotEmpty`. */
                        value: import("convex/values").VAny<any, "optional", string>;
                    }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
                }, "optional", "match" | "rules">;
                /**
                 * Asset fields: MIME types an asset may have, exact or with a wildcard subtype (`image/*`).
                 * Rich text fields with `allowAssetEmbeds`: the file types embedded assets may have.
                 */
                allowedMimeTypes: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
                /** Rich text fields: assets of the library may be embedded (docs/RICH-TEXT.md). */
                allowAssetEmbeds: import("convex/values").VBoolean<boolean | undefined, "optional">;
                /** Taxonomy fields: the taxonomy (`tax_…`) whose terms the field takes. */
                taxonomyId: import("convex/values").VString<string | undefined, "optional">;
                /** Taxonomy fields: only terms without children may be picked. */
                leafOnly: import("convex/values").VBoolean<boolean | undefined, "optional">;
                /** Taxonomy fields: only this term (`trm_…`) and its descendants may be picked. */
                rootTermId: import("convex/values").VString<string | undefined, "optional">;
                /** Remote and external reference fields: the remote source's stable id (`rsc_…`). */
                remoteSourceId: import("convex/values").VString<string | undefined, "optional">;
                /** Remote and external reference fields: the source's SDL type (without its type prefix). */
                remoteType: import("convex/values").VString<string | undefined, "optional">;
                /** Remote fields: what to ask the source, templated with `{{doc.<apiId>}}` and `{{locale}}`. */
                remoteRequest: import("convex/values").VObject<{
                    body?: string | undefined;
                    method?: "GET" | "POST" | undefined;
                    path?: string | undefined;
                    query?: string | undefined;
                    resultPath?: string | undefined;
                    variables?: string | undefined;
                } | undefined, {
                    method: import("convex/values").VUnion<"GET" | "POST" | undefined, [import("convex/values").VLiteral<"GET", "required">, import("convex/values").VLiteral<"POST", "required">], "optional", never>;
                    path: import("convex/values").VString<string | undefined, "optional">;
                    body: import("convex/values").VString<string | undefined, "optional">;
                    query: import("convex/values").VString<string | undefined, "optional">;
                    variables: import("convex/values").VString<string | undefined, "optional">;
                    resultPath: import("convex/values").VString<string | undefined, "optional">;
                }, "optional", "body" | "method" | "path" | "query" | "resultPath" | "variables">;
                /**
                 * Text fields: `false` keeps the field's values free of stega in preview reads (visual
                 * editing, docs/VISUAL-EDITING.md), e.g. text used as an id or in markup attributes.
                 */
                stega: import("convex/values").VBoolean<boolean | undefined, "optional">;
            }, "optional", "allowAssetEmbeds" | "allowedComponentIds" | "allowedMimeTypes" | "allowedModelIds" | "assetRules" | "assetRules.aspectRatio" | "assetRules.maxBytes" | "assetRules.maxHeight" | "assetRules.maxWidth" | "assetRules.minBytes" | "assetRules.minHeight" | "assetRules.minWidth" | "codeLanguage" | "enumerationId" | "inverseOf" | "inverseOf.fieldId" | "inverseOf.modelId" | "jsonSchema" | "leafOnly" | "remoteRequest" | "remoteRequest.body" | "remoteRequest.method" | "remoteRequest.path" | "remoteRequest.query" | "remoteRequest.resultPath" | "remoteRequest.variables" | "remoteSourceId" | "remoteType" | "requiredWhen" | "requiredWhen.match" | "requiredWhen.rules" | "rootTermId" | "showWhen" | "showWhen.match" | "showWhen.rules" | "slugSourceFieldId" | "slugTemplate" | "stega" | "taxonomyId">;
            /** The id of the model's field group this field sits in; absent means ungrouped. */
            groupId: import("convex/values").VString<string | undefined, "optional">;
            /**
             * Variants (PERS-01, docs/VARIANTS.md): the field's value can differ per variant of an entry.
             * Only in models with `variants`; absent when false.
             */
            variant: import("convex/values").VBoolean<boolean | undefined, "optional">;
        }, "required", "aiInstructions" | "apiId" | "config" | "config.allowAssetEmbeds" | "config.allowedComponentIds" | "config.allowedMimeTypes" | "config.allowedModelIds" | "config.assetRules" | "config.assetRules.aspectRatio" | "config.assetRules.maxBytes" | "config.assetRules.maxHeight" | "config.assetRules.maxWidth" | "config.assetRules.minBytes" | "config.assetRules.minHeight" | "config.assetRules.minWidth" | "config.codeLanguage" | "config.enumerationId" | "config.inverseOf" | "config.inverseOf.fieldId" | "config.inverseOf.modelId" | "config.jsonSchema" | "config.leafOnly" | "config.remoteRequest" | "config.remoteRequest.body" | "config.remoteRequest.method" | "config.remoteRequest.path" | "config.remoteRequest.query" | "config.remoteRequest.resultPath" | "config.remoteRequest.variables" | "config.remoteSourceId" | "config.remoteType" | "config.requiredWhen" | "config.requiredWhen.match" | "config.requiredWhen.rules" | "config.rootTermId" | "config.showWhen" | "config.showWhen.match" | "config.showWhen.rules" | "config.slugSourceFieldId" | "config.slugTemplate" | "config.stega" | "config.taxonomyId" | "deprecated" | "deprecationReason" | "description" | "displayName" | "filterable" | "groupId" | "id" | "initialValue" | "list" | "localized" | "placeholder" | "required" | "searchable" | "type" | "unique" | "validations" | "validations.custom" | "validations.max" | "validations.maxItems" | "validations.maxLength" | "validations.min" | "validations.minItems" | "validations.minLength" | "validations.pattern" | "validations.pattern.flags" | "validations.pattern.message" | "validations.pattern.regex" | "variant" | "visibility" | `initialValue.${string}`>, "required">;
        titleFieldId: import("convex/values").VString<string | undefined, "optional">;
        /** Ordered field groups; absent when the model has none (never an empty array). */
        groups: import("convex/values").VArray<{
            apiId: string;
            collapsed?: boolean | undefined;
            description?: string | undefined;
            displayName: string;
            id: string;
            kind: "section" | "tab";
        }[] | undefined, import("convex/values").VObject<{
            apiId: string;
            collapsed?: boolean | undefined;
            description?: string | undefined;
            displayName: string;
            id: string;
            kind: "section" | "tab";
        }, {
            id: import("convex/values").VString<string, "required">;
            apiId: import("convex/values").VString<string, "required">;
            displayName: import("convex/values").VString<string, "required">;
            kind: import("convex/values").VUnion<"section" | "tab", [import("convex/values").VLiteral<"tab", "required">, import("convex/values").VLiteral<"section", "required">], "required", never>;
            description: import("convex/values").VString<string | undefined, "optional">;
            /** Sections only: start collapsed in the editor. */
            collapsed: import("convex/values").VBoolean<boolean | undefined, "optional">;
        }, "required", "apiId" | "collapsed" | "description" | "displayName" | "id" | "kind">, "optional">;
        /**
         * Hierarchies (MOD-16): entries get an optional parent entry of the same model and an order
         * among siblings. Absent when false.
         */
        hierarchical: import("convex/values").VBoolean<boolean | undefined, "optional">;
        /**
         * Variants (PERS-01, docs/VARIANTS.md): entries can have variants for segments, which override
         * the fields marked `variant`. Absent when false.
         */
        variants: import("convex/values").VBoolean<boolean | undefined, "optional">;
    }, "required", "apiId" | "description" | "displayName" | "fields" | "groups" | "hierarchical" | "id" | "kind" | "pluralApiId" | "titleFieldId" | "variants">, "required">;
    enumerations: import("convex/values").VArray<{
        apiId: string;
        displayName: string;
        id: string;
        values: {
            apiId: string;
            displayName: string;
            id: string;
        }[];
    }[], import("convex/values").VObject<{
        apiId: string;
        displayName: string;
        id: string;
        values: {
            apiId: string;
            displayName: string;
            id: string;
        }[];
    }, {
        id: import("convex/values").VString<string, "required">;
        apiId: import("convex/values").VString<string, "required">;
        displayName: import("convex/values").VString<string, "required">;
        values: import("convex/values").VArray<{
            apiId: string;
            displayName: string;
            id: string;
        }[], import("convex/values").VObject<{
            apiId: string;
            displayName: string;
            id: string;
        }, {
            id: import("convex/values").VString<string, "required">;
            apiId: import("convex/values").VString<string, "required">;
            displayName: import("convex/values").VString<string, "required">;
        }, "required", "apiId" | "displayName" | "id">, "required">;
    }, "required", "apiId" | "displayName" | "id" | "values">, "required">;
    /** Absent when the environment has none (never an empty array). */
    taxonomies: import("convex/values").VArray<{
        apiId: string;
        description?: string | undefined;
        displayName: string;
        id: string;
    }[] | undefined, import("convex/values").VObject<{
        apiId: string;
        description?: string | undefined;
        displayName: string;
        id: string;
    }, {
        id: import("convex/values").VString<string, "required">;
        apiId: import("convex/values").VString<string, "required">;
        displayName: import("convex/values").VString<string, "required">;
        description: import("convex/values").VString<string | undefined, "optional">;
    }, "required", "apiId" | "description" | "displayName" | "id">, "optional">;
}, "required", "enumerations" | "models" | "taxonomies">;
export type Validations = Infer<typeof validationsV>;
export type FieldConfig = Infer<typeof fieldConfigV>;
export type AssetRules = Infer<typeof assetRulesV>;
export type Visibility = Infer<typeof visibilityV>;
export type FieldDef = Infer<typeof fieldDefV>;
export type FieldGroupKind = Infer<typeof fieldGroupKindV>;
export type FieldGroupDef = Infer<typeof fieldGroupDefV>;
export type ModelKind = Infer<typeof modelKindV>;
export type ModelDef = Infer<typeof modelDefV>;
export type EnumerationValue = Infer<typeof enumerationValueV>;
export type EnumerationDef = Infer<typeof enumerationDefV>;
export type TaxonomyDef = Infer<typeof taxonomyDefV>;
export type SchemaSnapshot = Infer<typeof schemaSnapshotV>;
export declare const EMPTY_SNAPSHOT: SchemaSnapshot;
