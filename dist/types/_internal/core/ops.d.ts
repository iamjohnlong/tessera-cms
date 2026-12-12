import { type Infer } from "convex/values";
/**
 * Every field property except `id` and `type`; a type change is delete + add, as in Hygraph.
 * In every patch, `null` removes an optional property.
 */
export declare const fieldPatchV: import("convex/values").VObject<{
    aiInstructions?: string | null | undefined;
    apiId?: string | undefined;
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
    } | null | undefined;
    deprecated?: boolean | null | undefined;
    deprecationReason?: string | null | undefined;
    description?: string | null | undefined;
    displayName?: string | undefined;
    filterable?: boolean | undefined;
    groupId?: string | null | undefined;
    initialValue?: any;
    list?: boolean | undefined;
    localized?: boolean | undefined;
    placeholder?: string | null | undefined;
    required?: boolean | undefined;
    searchable?: boolean | undefined;
    unique?: boolean | undefined;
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
    } | null | undefined;
    variant?: boolean | null | undefined;
    visibility?: "apiOnly" | "hidden" | "readOnly" | "readWrite" | undefined;
}, {
    apiId: import("convex/values").VString<string | undefined, "optional">;
    displayName: import("convex/values").VString<string | undefined, "optional">;
    description: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
    placeholder: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
    aiInstructions: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
    deprecated: import("convex/values").VUnion<boolean | null | undefined, [import("convex/values").VBoolean<boolean, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
    deprecationReason: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
    list: import("convex/values").VBoolean<boolean | undefined, "optional">;
    required: import("convex/values").VBoolean<boolean | undefined, "optional">;
    unique: import("convex/values").VBoolean<boolean | undefined, "optional">;
    localized: import("convex/values").VBoolean<boolean | undefined, "optional">;
    visibility: import("convex/values").VUnion<"apiOnly" | "hidden" | "readOnly" | "readWrite" | undefined, [import("convex/values").VLiteral<"readWrite", "required">, import("convex/values").VLiteral<"readOnly", "required">, import("convex/values").VLiteral<"hidden", "required">, import("convex/values").VLiteral<"apiOnly", "required">], "optional", never>;
    filterable: import("convex/values").VBoolean<boolean | undefined, "optional">;
    searchable: import("convex/values").VBoolean<boolean | undefined, "optional">;
    initialValue: import("convex/values").VAny<any, "optional", string>;
    validations: import("convex/values").VUnion<{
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
    } | null | undefined, [import("convex/values").VObject<{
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
        custom: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
    }, "required", "custom" | "max" | "maxItems" | "maxLength" | "min" | "minItems" | "minLength" | "pattern" | "pattern.flags" | "pattern.message" | "pattern.regex">, import("convex/values").VNull<null, "required">], "optional", "custom" | "max" | "maxItems" | "maxLength" | "min" | "minItems" | "minLength" | "pattern" | "pattern.flags" | "pattern.message" | "pattern.regex">;
    config: import("convex/values").VUnion<{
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
    } | null | undefined, [import("convex/values").VObject<{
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
        slugTemplate: import("convex/values").VString<string | undefined, "optional">;
        jsonSchema: import("convex/values").VString<string | undefined, "optional">;
        codeLanguage: import("convex/values").VString<string | undefined, "optional">;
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
                value: import("convex/values").VAny<any, "optional", string>;
            }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
        }, "optional", "match" | "rules">;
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
                value: import("convex/values").VAny<any, "optional", string>;
            }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
        }, "optional", "match" | "rules">;
        allowedMimeTypes: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
        allowAssetEmbeds: import("convex/values").VBoolean<boolean | undefined, "optional">;
        taxonomyId: import("convex/values").VString<string | undefined, "optional">;
        leafOnly: import("convex/values").VBoolean<boolean | undefined, "optional">;
        rootTermId: import("convex/values").VString<string | undefined, "optional">;
        remoteSourceId: import("convex/values").VString<string | undefined, "optional">;
        remoteType: import("convex/values").VString<string | undefined, "optional">;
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
        stega: import("convex/values").VBoolean<boolean | undefined, "optional">;
    }, "required", "allowAssetEmbeds" | "allowedComponentIds" | "allowedMimeTypes" | "allowedModelIds" | "assetRules" | "assetRules.aspectRatio" | "assetRules.maxBytes" | "assetRules.maxHeight" | "assetRules.maxWidth" | "assetRules.minBytes" | "assetRules.minHeight" | "assetRules.minWidth" | "codeLanguage" | "enumerationId" | "inverseOf" | "inverseOf.fieldId" | "inverseOf.modelId" | "jsonSchema" | "leafOnly" | "remoteRequest" | "remoteRequest.body" | "remoteRequest.method" | "remoteRequest.path" | "remoteRequest.query" | "remoteRequest.resultPath" | "remoteRequest.variables" | "remoteSourceId" | "remoteType" | "requiredWhen" | "requiredWhen.match" | "requiredWhen.rules" | "rootTermId" | "showWhen" | "showWhen.match" | "showWhen.rules" | "slugSourceFieldId" | "slugTemplate" | "stega" | "taxonomyId">, import("convex/values").VNull<null, "required">], "optional", "allowAssetEmbeds" | "allowedComponentIds" | "allowedMimeTypes" | "allowedModelIds" | "assetRules" | "assetRules.aspectRatio" | "assetRules.maxBytes" | "assetRules.maxHeight" | "assetRules.maxWidth" | "assetRules.minBytes" | "assetRules.minHeight" | "assetRules.minWidth" | "codeLanguage" | "enumerationId" | "inverseOf" | "inverseOf.fieldId" | "inverseOf.modelId" | "jsonSchema" | "leafOnly" | "remoteRequest" | "remoteRequest.body" | "remoteRequest.method" | "remoteRequest.path" | "remoteRequest.query" | "remoteRequest.resultPath" | "remoteRequest.variables" | "remoteSourceId" | "remoteType" | "requiredWhen" | "requiredWhen.match" | "requiredWhen.rules" | "rootTermId" | "showWhen" | "showWhen.match" | "showWhen.rules" | "slugSourceFieldId" | "slugTemplate" | "stega" | "taxonomyId">;
    groupId: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
    /** Turning it off drops the field's variant values, so it counts as destructive. */
    variant: import("convex/values").VUnion<boolean | null | undefined, [import("convex/values").VBoolean<boolean, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
}, "required", "aiInstructions" | "apiId" | "config" | "config.allowAssetEmbeds" | "config.allowedComponentIds" | "config.allowedMimeTypes" | "config.allowedModelIds" | "config.assetRules" | "config.assetRules.aspectRatio" | "config.assetRules.maxBytes" | "config.assetRules.maxHeight" | "config.assetRules.maxWidth" | "config.assetRules.minBytes" | "config.assetRules.minHeight" | "config.assetRules.minWidth" | "config.codeLanguage" | "config.enumerationId" | "config.inverseOf" | "config.inverseOf.fieldId" | "config.inverseOf.modelId" | "config.jsonSchema" | "config.leafOnly" | "config.remoteRequest" | "config.remoteRequest.body" | "config.remoteRequest.method" | "config.remoteRequest.path" | "config.remoteRequest.query" | "config.remoteRequest.resultPath" | "config.remoteRequest.variables" | "config.remoteSourceId" | "config.remoteType" | "config.requiredWhen" | "config.requiredWhen.match" | "config.requiredWhen.rules" | "config.rootTermId" | "config.showWhen" | "config.showWhen.match" | "config.showWhen.rules" | "config.slugSourceFieldId" | "config.slugTemplate" | "config.stega" | "config.taxonomyId" | "deprecated" | "deprecationReason" | "description" | "displayName" | "filterable" | "groupId" | "initialValue" | "list" | "localized" | "placeholder" | "required" | "searchable" | "unique" | "validations" | "validations.custom" | "validations.max" | "validations.maxItems" | "validations.maxLength" | "validations.min" | "validations.minItems" | "validations.minLength" | "validations.pattern" | "validations.pattern.flags" | "validations.pattern.message" | "validations.pattern.regex" | "variant" | "visibility" | `initialValue.${string}`>;
/** Every group property except `id`. */
export declare const groupPatchV: import("convex/values").VObject<{
    apiId?: string | undefined;
    collapsed?: boolean | null | undefined;
    description?: string | null | undefined;
    displayName?: string | undefined;
    kind?: "section" | "tab" | undefined;
}, {
    apiId: import("convex/values").VString<string | undefined, "optional">;
    displayName: import("convex/values").VString<string | undefined, "optional">;
    kind: import("convex/values").VUnion<"section" | "tab" | undefined, [import("convex/values").VLiteral<"tab", "required">, import("convex/values").VLiteral<"section", "required">], "optional", never>;
    description: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
    collapsed: import("convex/values").VUnion<boolean | null | undefined, [import("convex/values").VBoolean<boolean, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
}, "required", "apiId" | "collapsed" | "description" | "displayName" | "kind">;
export declare const modelPatchV: import("convex/values").VObject<{
    apiId?: string | undefined;
    description?: string | null | undefined;
    displayName?: string | undefined;
    hierarchical?: boolean | null | undefined;
    kind?: "component" | "model" | "singleton" | undefined;
    pluralApiId?: string | undefined;
    titleFieldId?: string | null | undefined;
    variants?: boolean | null | undefined;
}, {
    apiId: import("convex/values").VString<string | undefined, "optional">;
    /** Changing a model's kind can strand its entries, so it counts as destructive. */
    kind: import("convex/values").VUnion<"component" | "model" | "singleton" | undefined, [import("convex/values").VLiteral<"model", "required">, import("convex/values").VLiteral<"singleton", "required">, import("convex/values").VLiteral<"component", "required">], "optional", never>;
    pluralApiId: import("convex/values").VString<string | undefined, "optional">;
    displayName: import("convex/values").VString<string | undefined, "optional">;
    description: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
    titleFieldId: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
    /** Turning a hierarchy off drops every entry's parent, so it counts as destructive. */
    hierarchical: import("convex/values").VUnion<boolean | null | undefined, [import("convex/values").VBoolean<boolean, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
    /** Turning variants off deletes every entry's variants, so it counts as destructive. */
    variants: import("convex/values").VUnion<boolean | null | undefined, [import("convex/values").VBoolean<boolean, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
}, "required", "apiId" | "description" | "displayName" | "hierarchical" | "kind" | "pluralApiId" | "titleFieldId" | "variants">;
export declare const enumerationPatchV: import("convex/values").VObject<{
    apiId?: string | undefined;
    displayName?: string | undefined;
    values?: {
        apiId: string;
        displayName: string;
        id: string;
    }[] | undefined;
}, {
    apiId: import("convex/values").VString<string | undefined, "optional">;
    displayName: import("convex/values").VString<string | undefined, "optional">;
    values: import("convex/values").VArray<{
        apiId: string;
        displayName: string;
        id: string;
    }[] | undefined, import("convex/values").VObject<{
        apiId: string;
        displayName: string;
        id: string;
    }, {
        id: import("convex/values").VString<string, "required">;
        apiId: import("convex/values").VString<string, "required">;
        displayName: import("convex/values").VString<string, "required">;
    }, "required", "apiId" | "displayName" | "id">, "optional">;
}, "required", "apiId" | "displayName" | "values">;
export declare const taxonomyPatchV: import("convex/values").VObject<{
    apiId?: string | undefined;
    description?: string | null | undefined;
    displayName?: string | undefined;
}, {
    apiId: import("convex/values").VString<string | undefined, "optional">;
    displayName: import("convex/values").VString<string | undefined, "optional">;
    description: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
}, "required", "apiId" | "description" | "displayName">;
export declare const schemaOpV: import("convex/values").VUnion<{
    model: {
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
    };
    op: "createModel";
} | {
    modelId: string;
    op: "updateModel";
    patch: {
        apiId?: string | undefined;
        description?: string | null | undefined;
        displayName?: string | undefined;
        hierarchical?: boolean | null | undefined;
        kind?: "component" | "model" | "singleton" | undefined;
        pluralApiId?: string | undefined;
        titleFieldId?: string | null | undefined;
        variants?: boolean | null | undefined;
    };
} | {
    modelId: string;
    op: "deleteModel";
} | {
    field: {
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
    };
    migrationValue?: any;
    modelId: string;
    op: "addField";
    position?: number | undefined;
} | {
    fieldId: string;
    migrationValue?: any;
    modelId: string;
    op: "updateField";
    patch: {
        aiInstructions?: string | null | undefined;
        apiId?: string | undefined;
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
        } | null | undefined;
        deprecated?: boolean | null | undefined;
        deprecationReason?: string | null | undefined;
        description?: string | null | undefined;
        displayName?: string | undefined;
        filterable?: boolean | undefined;
        groupId?: string | null | undefined;
        initialValue?: any;
        list?: boolean | undefined;
        localized?: boolean | undefined;
        placeholder?: string | null | undefined;
        required?: boolean | undefined;
        searchable?: boolean | undefined;
        unique?: boolean | undefined;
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
        } | null | undefined;
        variant?: boolean | null | undefined;
        visibility?: "apiOnly" | "hidden" | "readOnly" | "readWrite" | undefined;
    };
} | {
    fieldId: string;
    modelId: string;
    op: "deleteField";
} | {
    fieldIds: string[];
    modelId: string;
    op: "reorderFields";
} | {
    group: {
        apiId: string;
        collapsed?: boolean | undefined;
        description?: string | undefined;
        displayName: string;
        id: string;
        kind: "section" | "tab";
    };
    modelId: string;
    op: "createGroup";
    position?: number | undefined;
} | {
    groupId: string;
    modelId: string;
    op: "updateGroup";
    patch: {
        apiId?: string | undefined;
        collapsed?: boolean | null | undefined;
        description?: string | null | undefined;
        displayName?: string | undefined;
        kind?: "section" | "tab" | undefined;
    };
} | {
    groupId: string;
    modelId: string;
    op: "deleteGroup";
} | {
    groupIds: string[];
    modelId: string;
    op: "reorderGroups";
} | {
    enumeration: {
        apiId: string;
        displayName: string;
        id: string;
        values: {
            apiId: string;
            displayName: string;
            id: string;
        }[];
    };
    op: "createEnumeration";
} | {
    enumerationId: string;
    op: "updateEnumeration";
    patch: {
        apiId?: string | undefined;
        displayName?: string | undefined;
        values?: {
            apiId: string;
            displayName: string;
            id: string;
        }[] | undefined;
    };
} | {
    enumerationId: string;
    op: "deleteEnumeration";
} | {
    op: "createTaxonomy";
    taxonomy: {
        apiId: string;
        description?: string | undefined;
        displayName: string;
        id: string;
    };
} | {
    op: "updateTaxonomy";
    patch: {
        apiId?: string | undefined;
        description?: string | null | undefined;
        displayName?: string | undefined;
    };
    taxonomyId: string;
} | {
    op: "deleteTaxonomy";
    taxonomyId: string;
}, [import("convex/values").VObject<{
    model: {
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
    };
    op: "createModel";
}, {
    op: import("convex/values").VLiteral<"createModel", "required">;
    model: import("convex/values").VObject<{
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
            placeholder: import("convex/values").VString<string | undefined, "optional">;
            aiInstructions: import("convex/values").VString<string | undefined, "optional">;
            deprecated: import("convex/values").VBoolean<boolean | undefined, "optional">;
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
                slugTemplate: import("convex/values").VString<string | undefined, "optional">;
                jsonSchema: import("convex/values").VString<string | undefined, "optional">;
                codeLanguage: import("convex/values").VString<string | undefined, "optional">;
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
                        value: import("convex/values").VAny<any, "optional", string>;
                    }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
                }, "optional", "match" | "rules">;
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
                        value: import("convex/values").VAny<any, "optional", string>;
                    }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
                }, "optional", "match" | "rules">;
                allowedMimeTypes: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
                allowAssetEmbeds: import("convex/values").VBoolean<boolean | undefined, "optional">;
                taxonomyId: import("convex/values").VString<string | undefined, "optional">;
                leafOnly: import("convex/values").VBoolean<boolean | undefined, "optional">;
                rootTermId: import("convex/values").VString<string | undefined, "optional">;
                remoteSourceId: import("convex/values").VString<string | undefined, "optional">;
                remoteType: import("convex/values").VString<string | undefined, "optional">;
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
                stega: import("convex/values").VBoolean<boolean | undefined, "optional">;
            }, "optional", "allowAssetEmbeds" | "allowedComponentIds" | "allowedMimeTypes" | "allowedModelIds" | "assetRules" | "assetRules.aspectRatio" | "assetRules.maxBytes" | "assetRules.maxHeight" | "assetRules.maxWidth" | "assetRules.minBytes" | "assetRules.minHeight" | "assetRules.minWidth" | "codeLanguage" | "enumerationId" | "inverseOf" | "inverseOf.fieldId" | "inverseOf.modelId" | "jsonSchema" | "leafOnly" | "remoteRequest" | "remoteRequest.body" | "remoteRequest.method" | "remoteRequest.path" | "remoteRequest.query" | "remoteRequest.resultPath" | "remoteRequest.variables" | "remoteSourceId" | "remoteType" | "requiredWhen" | "requiredWhen.match" | "requiredWhen.rules" | "rootTermId" | "showWhen" | "showWhen.match" | "showWhen.rules" | "slugSourceFieldId" | "slugTemplate" | "stega" | "taxonomyId">;
            groupId: import("convex/values").VString<string | undefined, "optional">;
            variant: import("convex/values").VBoolean<boolean | undefined, "optional">;
        }, "required", "aiInstructions" | "apiId" | "config" | "config.allowAssetEmbeds" | "config.allowedComponentIds" | "config.allowedMimeTypes" | "config.allowedModelIds" | "config.assetRules" | "config.assetRules.aspectRatio" | "config.assetRules.maxBytes" | "config.assetRules.maxHeight" | "config.assetRules.maxWidth" | "config.assetRules.minBytes" | "config.assetRules.minHeight" | "config.assetRules.minWidth" | "config.codeLanguage" | "config.enumerationId" | "config.inverseOf" | "config.inverseOf.fieldId" | "config.inverseOf.modelId" | "config.jsonSchema" | "config.leafOnly" | "config.remoteRequest" | "config.remoteRequest.body" | "config.remoteRequest.method" | "config.remoteRequest.path" | "config.remoteRequest.query" | "config.remoteRequest.resultPath" | "config.remoteRequest.variables" | "config.remoteSourceId" | "config.remoteType" | "config.requiredWhen" | "config.requiredWhen.match" | "config.requiredWhen.rules" | "config.rootTermId" | "config.showWhen" | "config.showWhen.match" | "config.showWhen.rules" | "config.slugSourceFieldId" | "config.slugTemplate" | "config.stega" | "config.taxonomyId" | "deprecated" | "deprecationReason" | "description" | "displayName" | "filterable" | "groupId" | "id" | "initialValue" | "list" | "localized" | "placeholder" | "required" | "searchable" | "type" | "unique" | "validations" | "validations.custom" | "validations.max" | "validations.maxItems" | "validations.maxLength" | "validations.min" | "validations.minItems" | "validations.minLength" | "validations.pattern" | "validations.pattern.flags" | "validations.pattern.message" | "validations.pattern.regex" | "variant" | "visibility" | `initialValue.${string}`>, "required">;
        titleFieldId: import("convex/values").VString<string | undefined, "optional">;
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
            collapsed: import("convex/values").VBoolean<boolean | undefined, "optional">;
        }, "required", "apiId" | "collapsed" | "description" | "displayName" | "id" | "kind">, "optional">;
        hierarchical: import("convex/values").VBoolean<boolean | undefined, "optional">;
        variants: import("convex/values").VBoolean<boolean | undefined, "optional">;
    }, "required", "apiId" | "description" | "displayName" | "fields" | "groups" | "hierarchical" | "id" | "kind" | "pluralApiId" | "titleFieldId" | "variants">;
}, "required", "model" | "model.apiId" | "model.description" | "model.displayName" | "model.fields" | "model.groups" | "model.hierarchical" | "model.id" | "model.kind" | "model.pluralApiId" | "model.titleFieldId" | "model.variants" | "op">, import("convex/values").VObject<{
    modelId: string;
    op: "updateModel";
    patch: {
        apiId?: string | undefined;
        description?: string | null | undefined;
        displayName?: string | undefined;
        hierarchical?: boolean | null | undefined;
        kind?: "component" | "model" | "singleton" | undefined;
        pluralApiId?: string | undefined;
        titleFieldId?: string | null | undefined;
        variants?: boolean | null | undefined;
    };
}, {
    op: import("convex/values").VLiteral<"updateModel", "required">;
    modelId: import("convex/values").VString<string, "required">;
    patch: import("convex/values").VObject<{
        apiId?: string | undefined;
        description?: string | null | undefined;
        displayName?: string | undefined;
        hierarchical?: boolean | null | undefined;
        kind?: "component" | "model" | "singleton" | undefined;
        pluralApiId?: string | undefined;
        titleFieldId?: string | null | undefined;
        variants?: boolean | null | undefined;
    }, {
        apiId: import("convex/values").VString<string | undefined, "optional">;
        /** Changing a model's kind can strand its entries, so it counts as destructive. */
        kind: import("convex/values").VUnion<"component" | "model" | "singleton" | undefined, [import("convex/values").VLiteral<"model", "required">, import("convex/values").VLiteral<"singleton", "required">, import("convex/values").VLiteral<"component", "required">], "optional", never>;
        pluralApiId: import("convex/values").VString<string | undefined, "optional">;
        displayName: import("convex/values").VString<string | undefined, "optional">;
        description: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
        titleFieldId: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
        /** Turning a hierarchy off drops every entry's parent, so it counts as destructive. */
        hierarchical: import("convex/values").VUnion<boolean | null | undefined, [import("convex/values").VBoolean<boolean, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
        /** Turning variants off deletes every entry's variants, so it counts as destructive. */
        variants: import("convex/values").VUnion<boolean | null | undefined, [import("convex/values").VBoolean<boolean, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
    }, "required", "apiId" | "description" | "displayName" | "hierarchical" | "kind" | "pluralApiId" | "titleFieldId" | "variants">;
}, "required", "modelId" | "op" | "patch" | "patch.apiId" | "patch.description" | "patch.displayName" | "patch.hierarchical" | "patch.kind" | "patch.pluralApiId" | "patch.titleFieldId" | "patch.variants">, import("convex/values").VObject<{
    modelId: string;
    op: "deleteModel";
}, {
    op: import("convex/values").VLiteral<"deleteModel", "required">;
    modelId: import("convex/values").VString<string, "required">;
}, "required", "modelId" | "op">, import("convex/values").VObject<{
    field: {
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
    };
    migrationValue?: any;
    modelId: string;
    op: "addField";
    position?: number | undefined;
}, {
    op: import("convex/values").VLiteral<"addField", "required">;
    modelId: import("convex/values").VString<string, "required">;
    field: import("convex/values").VObject<{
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
        placeholder: import("convex/values").VString<string | undefined, "optional">;
        aiInstructions: import("convex/values").VString<string | undefined, "optional">;
        deprecated: import("convex/values").VBoolean<boolean | undefined, "optional">;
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
            slugTemplate: import("convex/values").VString<string | undefined, "optional">;
            jsonSchema: import("convex/values").VString<string | undefined, "optional">;
            codeLanguage: import("convex/values").VString<string | undefined, "optional">;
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
                    value: import("convex/values").VAny<any, "optional", string>;
                }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
            }, "optional", "match" | "rules">;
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
                    value: import("convex/values").VAny<any, "optional", string>;
                }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
            }, "optional", "match" | "rules">;
            allowedMimeTypes: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
            allowAssetEmbeds: import("convex/values").VBoolean<boolean | undefined, "optional">;
            taxonomyId: import("convex/values").VString<string | undefined, "optional">;
            leafOnly: import("convex/values").VBoolean<boolean | undefined, "optional">;
            rootTermId: import("convex/values").VString<string | undefined, "optional">;
            remoteSourceId: import("convex/values").VString<string | undefined, "optional">;
            remoteType: import("convex/values").VString<string | undefined, "optional">;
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
            stega: import("convex/values").VBoolean<boolean | undefined, "optional">;
        }, "optional", "allowAssetEmbeds" | "allowedComponentIds" | "allowedMimeTypes" | "allowedModelIds" | "assetRules" | "assetRules.aspectRatio" | "assetRules.maxBytes" | "assetRules.maxHeight" | "assetRules.maxWidth" | "assetRules.minBytes" | "assetRules.minHeight" | "assetRules.minWidth" | "codeLanguage" | "enumerationId" | "inverseOf" | "inverseOf.fieldId" | "inverseOf.modelId" | "jsonSchema" | "leafOnly" | "remoteRequest" | "remoteRequest.body" | "remoteRequest.method" | "remoteRequest.path" | "remoteRequest.query" | "remoteRequest.resultPath" | "remoteRequest.variables" | "remoteSourceId" | "remoteType" | "requiredWhen" | "requiredWhen.match" | "requiredWhen.rules" | "rootTermId" | "showWhen" | "showWhen.match" | "showWhen.rules" | "slugSourceFieldId" | "slugTemplate" | "stega" | "taxonomyId">;
        groupId: import("convex/values").VString<string | undefined, "optional">;
        variant: import("convex/values").VBoolean<boolean | undefined, "optional">;
    }, "required", "aiInstructions" | "apiId" | "config" | "config.allowAssetEmbeds" | "config.allowedComponentIds" | "config.allowedMimeTypes" | "config.allowedModelIds" | "config.assetRules" | "config.assetRules.aspectRatio" | "config.assetRules.maxBytes" | "config.assetRules.maxHeight" | "config.assetRules.maxWidth" | "config.assetRules.minBytes" | "config.assetRules.minHeight" | "config.assetRules.minWidth" | "config.codeLanguage" | "config.enumerationId" | "config.inverseOf" | "config.inverseOf.fieldId" | "config.inverseOf.modelId" | "config.jsonSchema" | "config.leafOnly" | "config.remoteRequest" | "config.remoteRequest.body" | "config.remoteRequest.method" | "config.remoteRequest.path" | "config.remoteRequest.query" | "config.remoteRequest.resultPath" | "config.remoteRequest.variables" | "config.remoteSourceId" | "config.remoteType" | "config.requiredWhen" | "config.requiredWhen.match" | "config.requiredWhen.rules" | "config.rootTermId" | "config.showWhen" | "config.showWhen.match" | "config.showWhen.rules" | "config.slugSourceFieldId" | "config.slugTemplate" | "config.stega" | "config.taxonomyId" | "deprecated" | "deprecationReason" | "description" | "displayName" | "filterable" | "groupId" | "id" | "initialValue" | "list" | "localized" | "placeholder" | "required" | "searchable" | "type" | "unique" | "validations" | "validations.custom" | "validations.max" | "validations.maxItems" | "validations.maxLength" | "validations.min" | "validations.minItems" | "validations.minLength" | "validations.pattern" | "validations.pattern.flags" | "validations.pattern.message" | "validations.pattern.regex" | "variant" | "visibility" | `initialValue.${string}`>;
    position: import("convex/values").VFloat64<number | undefined, "optional">;
    migrationValue: import("convex/values").VAny<any, "optional", string>;
}, "required", "field" | "field.aiInstructions" | "field.apiId" | "field.config" | "field.config.allowAssetEmbeds" | "field.config.allowedComponentIds" | "field.config.allowedMimeTypes" | "field.config.allowedModelIds" | "field.config.assetRules" | "field.config.assetRules.aspectRatio" | "field.config.assetRules.maxBytes" | "field.config.assetRules.maxHeight" | "field.config.assetRules.maxWidth" | "field.config.assetRules.minBytes" | "field.config.assetRules.minHeight" | "field.config.assetRules.minWidth" | "field.config.codeLanguage" | "field.config.enumerationId" | "field.config.inverseOf" | "field.config.inverseOf.fieldId" | "field.config.inverseOf.modelId" | "field.config.jsonSchema" | "field.config.leafOnly" | "field.config.remoteRequest" | "field.config.remoteRequest.body" | "field.config.remoteRequest.method" | "field.config.remoteRequest.path" | "field.config.remoteRequest.query" | "field.config.remoteRequest.resultPath" | "field.config.remoteRequest.variables" | "field.config.remoteSourceId" | "field.config.remoteType" | "field.config.requiredWhen" | "field.config.requiredWhen.match" | "field.config.requiredWhen.rules" | "field.config.rootTermId" | "field.config.showWhen" | "field.config.showWhen.match" | "field.config.showWhen.rules" | "field.config.slugSourceFieldId" | "field.config.slugTemplate" | "field.config.stega" | "field.config.taxonomyId" | "field.deprecated" | "field.deprecationReason" | "field.description" | "field.displayName" | "field.filterable" | "field.groupId" | "field.id" | "field.initialValue" | "field.list" | "field.localized" | "field.placeholder" | "field.required" | "field.searchable" | "field.type" | "field.unique" | "field.validations" | "field.validations.custom" | "field.validations.max" | "field.validations.maxItems" | "field.validations.maxLength" | "field.validations.min" | "field.validations.minItems" | "field.validations.minLength" | "field.validations.pattern" | "field.validations.pattern.flags" | "field.validations.pattern.message" | "field.validations.pattern.regex" | "field.variant" | "field.visibility" | "migrationValue" | "modelId" | "op" | "position" | `field.initialValue.${string}` | `migrationValue.${string}`>, import("convex/values").VObject<{
    fieldId: string;
    migrationValue?: any;
    modelId: string;
    op: "updateField";
    patch: {
        aiInstructions?: string | null | undefined;
        apiId?: string | undefined;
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
        } | null | undefined;
        deprecated?: boolean | null | undefined;
        deprecationReason?: string | null | undefined;
        description?: string | null | undefined;
        displayName?: string | undefined;
        filterable?: boolean | undefined;
        groupId?: string | null | undefined;
        initialValue?: any;
        list?: boolean | undefined;
        localized?: boolean | undefined;
        placeholder?: string | null | undefined;
        required?: boolean | undefined;
        searchable?: boolean | undefined;
        unique?: boolean | undefined;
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
        } | null | undefined;
        variant?: boolean | null | undefined;
        visibility?: "apiOnly" | "hidden" | "readOnly" | "readWrite" | undefined;
    };
}, {
    op: import("convex/values").VLiteral<"updateField", "required">;
    modelId: import("convex/values").VString<string, "required">;
    fieldId: import("convex/values").VString<string, "required">;
    patch: import("convex/values").VObject<{
        aiInstructions?: string | null | undefined;
        apiId?: string | undefined;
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
        } | null | undefined;
        deprecated?: boolean | null | undefined;
        deprecationReason?: string | null | undefined;
        description?: string | null | undefined;
        displayName?: string | undefined;
        filterable?: boolean | undefined;
        groupId?: string | null | undefined;
        initialValue?: any;
        list?: boolean | undefined;
        localized?: boolean | undefined;
        placeholder?: string | null | undefined;
        required?: boolean | undefined;
        searchable?: boolean | undefined;
        unique?: boolean | undefined;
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
        } | null | undefined;
        variant?: boolean | null | undefined;
        visibility?: "apiOnly" | "hidden" | "readOnly" | "readWrite" | undefined;
    }, {
        apiId: import("convex/values").VString<string | undefined, "optional">;
        displayName: import("convex/values").VString<string | undefined, "optional">;
        description: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
        placeholder: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
        aiInstructions: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
        deprecated: import("convex/values").VUnion<boolean | null | undefined, [import("convex/values").VBoolean<boolean, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
        deprecationReason: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
        list: import("convex/values").VBoolean<boolean | undefined, "optional">;
        required: import("convex/values").VBoolean<boolean | undefined, "optional">;
        unique: import("convex/values").VBoolean<boolean | undefined, "optional">;
        localized: import("convex/values").VBoolean<boolean | undefined, "optional">;
        visibility: import("convex/values").VUnion<"apiOnly" | "hidden" | "readOnly" | "readWrite" | undefined, [import("convex/values").VLiteral<"readWrite", "required">, import("convex/values").VLiteral<"readOnly", "required">, import("convex/values").VLiteral<"hidden", "required">, import("convex/values").VLiteral<"apiOnly", "required">], "optional", never>;
        filterable: import("convex/values").VBoolean<boolean | undefined, "optional">;
        searchable: import("convex/values").VBoolean<boolean | undefined, "optional">;
        initialValue: import("convex/values").VAny<any, "optional", string>;
        validations: import("convex/values").VUnion<{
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
        } | null | undefined, [import("convex/values").VObject<{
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
            custom: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
        }, "required", "custom" | "max" | "maxItems" | "maxLength" | "min" | "minItems" | "minLength" | "pattern" | "pattern.flags" | "pattern.message" | "pattern.regex">, import("convex/values").VNull<null, "required">], "optional", "custom" | "max" | "maxItems" | "maxLength" | "min" | "minItems" | "minLength" | "pattern" | "pattern.flags" | "pattern.message" | "pattern.regex">;
        config: import("convex/values").VUnion<{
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
        } | null | undefined, [import("convex/values").VObject<{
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
            slugTemplate: import("convex/values").VString<string | undefined, "optional">;
            jsonSchema: import("convex/values").VString<string | undefined, "optional">;
            codeLanguage: import("convex/values").VString<string | undefined, "optional">;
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
                    value: import("convex/values").VAny<any, "optional", string>;
                }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
            }, "optional", "match" | "rules">;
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
                    value: import("convex/values").VAny<any, "optional", string>;
                }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "required">;
            }, "optional", "match" | "rules">;
            allowedMimeTypes: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
            allowAssetEmbeds: import("convex/values").VBoolean<boolean | undefined, "optional">;
            taxonomyId: import("convex/values").VString<string | undefined, "optional">;
            leafOnly: import("convex/values").VBoolean<boolean | undefined, "optional">;
            rootTermId: import("convex/values").VString<string | undefined, "optional">;
            remoteSourceId: import("convex/values").VString<string | undefined, "optional">;
            remoteType: import("convex/values").VString<string | undefined, "optional">;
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
            stega: import("convex/values").VBoolean<boolean | undefined, "optional">;
        }, "required", "allowAssetEmbeds" | "allowedComponentIds" | "allowedMimeTypes" | "allowedModelIds" | "assetRules" | "assetRules.aspectRatio" | "assetRules.maxBytes" | "assetRules.maxHeight" | "assetRules.maxWidth" | "assetRules.minBytes" | "assetRules.minHeight" | "assetRules.minWidth" | "codeLanguage" | "enumerationId" | "inverseOf" | "inverseOf.fieldId" | "inverseOf.modelId" | "jsonSchema" | "leafOnly" | "remoteRequest" | "remoteRequest.body" | "remoteRequest.method" | "remoteRequest.path" | "remoteRequest.query" | "remoteRequest.resultPath" | "remoteRequest.variables" | "remoteSourceId" | "remoteType" | "requiredWhen" | "requiredWhen.match" | "requiredWhen.rules" | "rootTermId" | "showWhen" | "showWhen.match" | "showWhen.rules" | "slugSourceFieldId" | "slugTemplate" | "stega" | "taxonomyId">, import("convex/values").VNull<null, "required">], "optional", "allowAssetEmbeds" | "allowedComponentIds" | "allowedMimeTypes" | "allowedModelIds" | "assetRules" | "assetRules.aspectRatio" | "assetRules.maxBytes" | "assetRules.maxHeight" | "assetRules.maxWidth" | "assetRules.minBytes" | "assetRules.minHeight" | "assetRules.minWidth" | "codeLanguage" | "enumerationId" | "inverseOf" | "inverseOf.fieldId" | "inverseOf.modelId" | "jsonSchema" | "leafOnly" | "remoteRequest" | "remoteRequest.body" | "remoteRequest.method" | "remoteRequest.path" | "remoteRequest.query" | "remoteRequest.resultPath" | "remoteRequest.variables" | "remoteSourceId" | "remoteType" | "requiredWhen" | "requiredWhen.match" | "requiredWhen.rules" | "rootTermId" | "showWhen" | "showWhen.match" | "showWhen.rules" | "slugSourceFieldId" | "slugTemplate" | "stega" | "taxonomyId">;
        groupId: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
        /** Turning it off drops the field's variant values, so it counts as destructive. */
        variant: import("convex/values").VUnion<boolean | null | undefined, [import("convex/values").VBoolean<boolean, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
    }, "required", "aiInstructions" | "apiId" | "config" | "config.allowAssetEmbeds" | "config.allowedComponentIds" | "config.allowedMimeTypes" | "config.allowedModelIds" | "config.assetRules" | "config.assetRules.aspectRatio" | "config.assetRules.maxBytes" | "config.assetRules.maxHeight" | "config.assetRules.maxWidth" | "config.assetRules.minBytes" | "config.assetRules.minHeight" | "config.assetRules.minWidth" | "config.codeLanguage" | "config.enumerationId" | "config.inverseOf" | "config.inverseOf.fieldId" | "config.inverseOf.modelId" | "config.jsonSchema" | "config.leafOnly" | "config.remoteRequest" | "config.remoteRequest.body" | "config.remoteRequest.method" | "config.remoteRequest.path" | "config.remoteRequest.query" | "config.remoteRequest.resultPath" | "config.remoteRequest.variables" | "config.remoteSourceId" | "config.remoteType" | "config.requiredWhen" | "config.requiredWhen.match" | "config.requiredWhen.rules" | "config.rootTermId" | "config.showWhen" | "config.showWhen.match" | "config.showWhen.rules" | "config.slugSourceFieldId" | "config.slugTemplate" | "config.stega" | "config.taxonomyId" | "deprecated" | "deprecationReason" | "description" | "displayName" | "filterable" | "groupId" | "initialValue" | "list" | "localized" | "placeholder" | "required" | "searchable" | "unique" | "validations" | "validations.custom" | "validations.max" | "validations.maxItems" | "validations.maxLength" | "validations.min" | "validations.minItems" | "validations.minLength" | "validations.pattern" | "validations.pattern.flags" | "validations.pattern.message" | "validations.pattern.regex" | "variant" | "visibility" | `initialValue.${string}`>;
    migrationValue: import("convex/values").VAny<any, "optional", string>;
}, "required", "fieldId" | "migrationValue" | "modelId" | "op" | "patch" | "patch.aiInstructions" | "patch.apiId" | "patch.config" | "patch.config.allowAssetEmbeds" | "patch.config.allowedComponentIds" | "patch.config.allowedMimeTypes" | "patch.config.allowedModelIds" | "patch.config.assetRules" | "patch.config.assetRules.aspectRatio" | "patch.config.assetRules.maxBytes" | "patch.config.assetRules.maxHeight" | "patch.config.assetRules.maxWidth" | "patch.config.assetRules.minBytes" | "patch.config.assetRules.minHeight" | "patch.config.assetRules.minWidth" | "patch.config.codeLanguage" | "patch.config.enumerationId" | "patch.config.inverseOf" | "patch.config.inverseOf.fieldId" | "patch.config.inverseOf.modelId" | "patch.config.jsonSchema" | "patch.config.leafOnly" | "patch.config.remoteRequest" | "patch.config.remoteRequest.body" | "patch.config.remoteRequest.method" | "patch.config.remoteRequest.path" | "patch.config.remoteRequest.query" | "patch.config.remoteRequest.resultPath" | "patch.config.remoteRequest.variables" | "patch.config.remoteSourceId" | "patch.config.remoteType" | "patch.config.requiredWhen" | "patch.config.requiredWhen.match" | "patch.config.requiredWhen.rules" | "patch.config.rootTermId" | "patch.config.showWhen" | "patch.config.showWhen.match" | "patch.config.showWhen.rules" | "patch.config.slugSourceFieldId" | "patch.config.slugTemplate" | "patch.config.stega" | "patch.config.taxonomyId" | "patch.deprecated" | "patch.deprecationReason" | "patch.description" | "patch.displayName" | "patch.filterable" | "patch.groupId" | "patch.initialValue" | "patch.list" | "patch.localized" | "patch.placeholder" | "patch.required" | "patch.searchable" | "patch.unique" | "patch.validations" | "patch.validations.custom" | "patch.validations.max" | "patch.validations.maxItems" | "patch.validations.maxLength" | "patch.validations.min" | "patch.validations.minItems" | "patch.validations.minLength" | "patch.validations.pattern" | "patch.validations.pattern.flags" | "patch.validations.pattern.message" | "patch.validations.pattern.regex" | "patch.variant" | "patch.visibility" | `migrationValue.${string}` | `patch.initialValue.${string}`>, import("convex/values").VObject<{
    fieldId: string;
    modelId: string;
    op: "deleteField";
}, {
    op: import("convex/values").VLiteral<"deleteField", "required">;
    modelId: import("convex/values").VString<string, "required">;
    fieldId: import("convex/values").VString<string, "required">;
}, "required", "fieldId" | "modelId" | "op">, import("convex/values").VObject<{
    fieldIds: string[];
    modelId: string;
    op: "reorderFields";
}, {
    op: import("convex/values").VLiteral<"reorderFields", "required">;
    modelId: import("convex/values").VString<string, "required">;
    fieldIds: import("convex/values").VArray<string[], import("convex/values").VString<string, "required">, "required">;
}, "required", "fieldIds" | "modelId" | "op">, import("convex/values").VObject<{
    group: {
        apiId: string;
        collapsed?: boolean | undefined;
        description?: string | undefined;
        displayName: string;
        id: string;
        kind: "section" | "tab";
    };
    modelId: string;
    op: "createGroup";
    position?: number | undefined;
}, {
    op: import("convex/values").VLiteral<"createGroup", "required">;
    modelId: import("convex/values").VString<string, "required">;
    group: import("convex/values").VObject<{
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
        collapsed: import("convex/values").VBoolean<boolean | undefined, "optional">;
    }, "required", "apiId" | "collapsed" | "description" | "displayName" | "id" | "kind">;
    position: import("convex/values").VFloat64<number | undefined, "optional">;
}, "required", "group" | "group.apiId" | "group.collapsed" | "group.description" | "group.displayName" | "group.id" | "group.kind" | "modelId" | "op" | "position">, import("convex/values").VObject<{
    groupId: string;
    modelId: string;
    op: "updateGroup";
    patch: {
        apiId?: string | undefined;
        collapsed?: boolean | null | undefined;
        description?: string | null | undefined;
        displayName?: string | undefined;
        kind?: "section" | "tab" | undefined;
    };
}, {
    op: import("convex/values").VLiteral<"updateGroup", "required">;
    modelId: import("convex/values").VString<string, "required">;
    groupId: import("convex/values").VString<string, "required">;
    patch: import("convex/values").VObject<{
        apiId?: string | undefined;
        collapsed?: boolean | null | undefined;
        description?: string | null | undefined;
        displayName?: string | undefined;
        kind?: "section" | "tab" | undefined;
    }, {
        apiId: import("convex/values").VString<string | undefined, "optional">;
        displayName: import("convex/values").VString<string | undefined, "optional">;
        kind: import("convex/values").VUnion<"section" | "tab" | undefined, [import("convex/values").VLiteral<"tab", "required">, import("convex/values").VLiteral<"section", "required">], "optional", never>;
        description: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
        collapsed: import("convex/values").VUnion<boolean | null | undefined, [import("convex/values").VBoolean<boolean, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
    }, "required", "apiId" | "collapsed" | "description" | "displayName" | "kind">;
}, "required", "groupId" | "modelId" | "op" | "patch" | "patch.apiId" | "patch.collapsed" | "patch.description" | "patch.displayName" | "patch.kind">, import("convex/values").VObject<{
    groupId: string;
    modelId: string;
    op: "deleteGroup";
}, {
    op: import("convex/values").VLiteral<"deleteGroup", "required">;
    modelId: import("convex/values").VString<string, "required">;
    groupId: import("convex/values").VString<string, "required">;
}, "required", "groupId" | "modelId" | "op">, import("convex/values").VObject<{
    groupIds: string[];
    modelId: string;
    op: "reorderGroups";
}, {
    op: import("convex/values").VLiteral<"reorderGroups", "required">;
    modelId: import("convex/values").VString<string, "required">;
    groupIds: import("convex/values").VArray<string[], import("convex/values").VString<string, "required">, "required">;
}, "required", "groupIds" | "modelId" | "op">, import("convex/values").VObject<{
    enumeration: {
        apiId: string;
        displayName: string;
        id: string;
        values: {
            apiId: string;
            displayName: string;
            id: string;
        }[];
    };
    op: "createEnumeration";
}, {
    op: import("convex/values").VLiteral<"createEnumeration", "required">;
    enumeration: import("convex/values").VObject<{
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
}, "required", "enumeration" | "enumeration.apiId" | "enumeration.displayName" | "enumeration.id" | "enumeration.values" | "op">, import("convex/values").VObject<{
    enumerationId: string;
    op: "updateEnumeration";
    patch: {
        apiId?: string | undefined;
        displayName?: string | undefined;
        values?: {
            apiId: string;
            displayName: string;
            id: string;
        }[] | undefined;
    };
}, {
    op: import("convex/values").VLiteral<"updateEnumeration", "required">;
    enumerationId: import("convex/values").VString<string, "required">;
    patch: import("convex/values").VObject<{
        apiId?: string | undefined;
        displayName?: string | undefined;
        values?: {
            apiId: string;
            displayName: string;
            id: string;
        }[] | undefined;
    }, {
        apiId: import("convex/values").VString<string | undefined, "optional">;
        displayName: import("convex/values").VString<string | undefined, "optional">;
        values: import("convex/values").VArray<{
            apiId: string;
            displayName: string;
            id: string;
        }[] | undefined, import("convex/values").VObject<{
            apiId: string;
            displayName: string;
            id: string;
        }, {
            id: import("convex/values").VString<string, "required">;
            apiId: import("convex/values").VString<string, "required">;
            displayName: import("convex/values").VString<string, "required">;
        }, "required", "apiId" | "displayName" | "id">, "optional">;
    }, "required", "apiId" | "displayName" | "values">;
}, "required", "enumerationId" | "op" | "patch" | "patch.apiId" | "patch.displayName" | "patch.values">, import("convex/values").VObject<{
    enumerationId: string;
    op: "deleteEnumeration";
}, {
    op: import("convex/values").VLiteral<"deleteEnumeration", "required">;
    enumerationId: import("convex/values").VString<string, "required">;
}, "required", "enumerationId" | "op">, import("convex/values").VObject<{
    op: "createTaxonomy";
    taxonomy: {
        apiId: string;
        description?: string | undefined;
        displayName: string;
        id: string;
    };
}, {
    op: import("convex/values").VLiteral<"createTaxonomy", "required">;
    taxonomy: import("convex/values").VObject<{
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
}, "required", "op" | "taxonomy" | "taxonomy.apiId" | "taxonomy.description" | "taxonomy.displayName" | "taxonomy.id">, import("convex/values").VObject<{
    op: "updateTaxonomy";
    patch: {
        apiId?: string | undefined;
        description?: string | null | undefined;
        displayName?: string | undefined;
    };
    taxonomyId: string;
}, {
    op: import("convex/values").VLiteral<"updateTaxonomy", "required">;
    taxonomyId: import("convex/values").VString<string, "required">;
    patch: import("convex/values").VObject<{
        apiId?: string | undefined;
        description?: string | null | undefined;
        displayName?: string | undefined;
    }, {
        apiId: import("convex/values").VString<string | undefined, "optional">;
        displayName: import("convex/values").VString<string | undefined, "optional">;
        description: import("convex/values").VUnion<string | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
    }, "required", "apiId" | "description" | "displayName">;
}, "required", "op" | "patch" | "patch.apiId" | "patch.description" | "patch.displayName" | "taxonomyId">, import("convex/values").VObject<{
    op: "deleteTaxonomy";
    taxonomyId: string;
}, {
    op: import("convex/values").VLiteral<"deleteTaxonomy", "required">;
    taxonomyId: import("convex/values").VString<string, "required">;
}, "required", "op" | "taxonomyId">], "required", "enumeration" | "enumeration.apiId" | "enumeration.displayName" | "enumeration.id" | "enumeration.values" | "enumerationId" | "field" | "field.aiInstructions" | "field.apiId" | "field.config" | "field.config.allowAssetEmbeds" | "field.config.allowedComponentIds" | "field.config.allowedMimeTypes" | "field.config.allowedModelIds" | "field.config.assetRules" | "field.config.assetRules.aspectRatio" | "field.config.assetRules.maxBytes" | "field.config.assetRules.maxHeight" | "field.config.assetRules.maxWidth" | "field.config.assetRules.minBytes" | "field.config.assetRules.minHeight" | "field.config.assetRules.minWidth" | "field.config.codeLanguage" | "field.config.enumerationId" | "field.config.inverseOf" | "field.config.inverseOf.fieldId" | "field.config.inverseOf.modelId" | "field.config.jsonSchema" | "field.config.leafOnly" | "field.config.remoteRequest" | "field.config.remoteRequest.body" | "field.config.remoteRequest.method" | "field.config.remoteRequest.path" | "field.config.remoteRequest.query" | "field.config.remoteRequest.resultPath" | "field.config.remoteRequest.variables" | "field.config.remoteSourceId" | "field.config.remoteType" | "field.config.requiredWhen" | "field.config.requiredWhen.match" | "field.config.requiredWhen.rules" | "field.config.rootTermId" | "field.config.showWhen" | "field.config.showWhen.match" | "field.config.showWhen.rules" | "field.config.slugSourceFieldId" | "field.config.slugTemplate" | "field.config.stega" | "field.config.taxonomyId" | "field.deprecated" | "field.deprecationReason" | "field.description" | "field.displayName" | "field.filterable" | "field.groupId" | "field.id" | "field.initialValue" | "field.list" | "field.localized" | "field.placeholder" | "field.required" | "field.searchable" | "field.type" | "field.unique" | "field.validations" | "field.validations.custom" | "field.validations.max" | "field.validations.maxItems" | "field.validations.maxLength" | "field.validations.min" | "field.validations.minItems" | "field.validations.minLength" | "field.validations.pattern" | "field.validations.pattern.flags" | "field.validations.pattern.message" | "field.validations.pattern.regex" | "field.variant" | "field.visibility" | "fieldId" | "fieldIds" | "group" | "group.apiId" | "group.collapsed" | "group.description" | "group.displayName" | "group.id" | "group.kind" | "groupId" | "groupIds" | "migrationValue" | "model" | "model.apiId" | "model.description" | "model.displayName" | "model.fields" | "model.groups" | "model.hierarchical" | "model.id" | "model.kind" | "model.pluralApiId" | "model.titleFieldId" | "model.variants" | "modelId" | "op" | "patch" | "patch.aiInstructions" | "patch.apiId" | "patch.collapsed" | "patch.config" | "patch.config.allowAssetEmbeds" | "patch.config.allowedComponentIds" | "patch.config.allowedMimeTypes" | "patch.config.allowedModelIds" | "patch.config.assetRules" | "patch.config.assetRules.aspectRatio" | "patch.config.assetRules.maxBytes" | "patch.config.assetRules.maxHeight" | "patch.config.assetRules.maxWidth" | "patch.config.assetRules.minBytes" | "patch.config.assetRules.minHeight" | "patch.config.assetRules.minWidth" | "patch.config.codeLanguage" | "patch.config.enumerationId" | "patch.config.inverseOf" | "patch.config.inverseOf.fieldId" | "patch.config.inverseOf.modelId" | "patch.config.jsonSchema" | "patch.config.leafOnly" | "patch.config.remoteRequest" | "patch.config.remoteRequest.body" | "patch.config.remoteRequest.method" | "patch.config.remoteRequest.path" | "patch.config.remoteRequest.query" | "patch.config.remoteRequest.resultPath" | "patch.config.remoteRequest.variables" | "patch.config.remoteSourceId" | "patch.config.remoteType" | "patch.config.requiredWhen" | "patch.config.requiredWhen.match" | "patch.config.requiredWhen.rules" | "patch.config.rootTermId" | "patch.config.showWhen" | "patch.config.showWhen.match" | "patch.config.showWhen.rules" | "patch.config.slugSourceFieldId" | "patch.config.slugTemplate" | "patch.config.stega" | "patch.config.taxonomyId" | "patch.deprecated" | "patch.deprecationReason" | "patch.description" | "patch.displayName" | "patch.filterable" | "patch.groupId" | "patch.hierarchical" | "patch.initialValue" | "patch.kind" | "patch.list" | "patch.localized" | "patch.placeholder" | "patch.pluralApiId" | "patch.required" | "patch.searchable" | "patch.titleFieldId" | "patch.unique" | "patch.validations" | "patch.validations.custom" | "patch.validations.max" | "patch.validations.maxItems" | "patch.validations.maxLength" | "patch.validations.min" | "patch.validations.minItems" | "patch.validations.minLength" | "patch.validations.pattern" | "patch.validations.pattern.flags" | "patch.validations.pattern.message" | "patch.validations.pattern.regex" | "patch.values" | "patch.variant" | "patch.variants" | "patch.visibility" | "position" | "taxonomy" | "taxonomy.apiId" | "taxonomy.description" | "taxonomy.displayName" | "taxonomy.id" | "taxonomyId" | `field.initialValue.${string}` | `migrationValue.${string}` | `patch.initialValue.${string}`>;
export type FieldPatch = Infer<typeof fieldPatchV>;
export type ModelPatch = Infer<typeof modelPatchV>;
export type GroupPatch = Infer<typeof groupPatchV>;
export type EnumerationPatch = Infer<typeof enumerationPatchV>;
export type TaxonomyPatch = Infer<typeof taxonomyPatchV>;
export type SchemaOp = Infer<typeof schemaOpV>;
