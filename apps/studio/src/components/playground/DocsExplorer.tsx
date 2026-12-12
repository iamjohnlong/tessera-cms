import type { JSX } from "@solidjs/web";
import { Badge, EmptyState, Icon, IconButton } from "@tessera-cms/ui";
import {
  type GraphQLArgument,
  type GraphQLEnumValue,
  type GraphQLField,
  type GraphQLInputField,
  type GraphQLNamedType,
  type GraphQLSchema,
  type GraphQLType,
  getNamedType,
  isEnumType,
  isInputObjectType,
  isInterfaceType,
  isObjectType,
  isScalarType,
  isUnionType,
} from "graphql";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { t } from "~/i18n";

/** A place in the schema's docs: a type, or one of its fields. */
export interface DocsTarget {
  type: string;
  field?: string;
}

const MAX_RESULTS = 60;

const kindOf = (type: GraphQLNamedType) =>
  isObjectType(type)
    ? "type"
    : isInterfaceType(type)
      ? "interface"
      : isInputObjectType(type)
        ? "input"
        : isEnumType(type)
          ? "enum"
          : isUnionType(type)
            ? "union"
            : "scalar";

type AnyField = GraphQLField<unknown, unknown> | GraphQLInputField;

const fieldsOf = (type: GraphQLNamedType): AnyField[] =>
  isObjectType(type) || isInterfaceType(type) || isInputObjectType(type)
    ? Object.values(type.getFields())
    : [];

const LINK_CLASS =
  "rounded-sm font-mono text-(--cm-type) underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-brand";
const ROW_CLASS =
  "flex w-full min-w-0 flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-start outline-none hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-brand dark:hover:bg-white/6";
const HEADING_CLASS = "m-0 px-2 pt-3 pb-1 text-xs font-semibold tracking-wide text-muted uppercase";

/**
 * The schema's documentation, browsable: root types, every type with its fields, arguments,
 * enum values and deprecations, and a search over type and field names. `target` opens a place
 * from outside (the editor's "show in docs").
 */
export function DocsExplorer(props: {
  schema: GraphQLSchema | undefined;
  target: DocsTarget | null;
}) {
  const [stack, setStack] = createSignal<DocsTarget[]>([]);
  const [search, setSearch] = createSignal("");

  createEffect(
    () => props.target,
    (target) => {
      if (!target) return;
      setSearch("");
      setStack((current) => [...current, target]);
    },
  );

  const open = (target: DocsTarget) => {
    setSearch("");
    setStack((current) => [...current, target]);
  };
  const current = () => stack().at(-1);
  const types = createMemo(() =>
    Object.values(props.schema?.getTypeMap() ?? {})
      .filter((type) => !type.name.startsWith("__"))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  const results = createMemo(() => {
    const needle = search().trim().toLowerCase();
    if (!needle) return [];
    const found: DocsTarget[] = [];
    for (const type of types()) {
      if (type.name.toLowerCase().includes(needle)) found.push({ type: type.name });
    }
    for (const type of types()) {
      for (const field of fieldsOf(type)) {
        if (found.length >= MAX_RESULTS) return found;
        if (field.name.toLowerCase().includes(needle)) {
          found.push({ type: type.name, field: field.name });
        }
      }
    }
    return found.slice(0, MAX_RESULTS);
  });

  /** A type reference like `[Post!]!`, with its named type as a link. */
  const TypeLink = (linkProps: { type: GraphQLType }): JSX.Element => {
    const named = () => getNamedType(linkProps.type).name;
    const wrapping = () => String(linkProps.type).split(named());
    return (
      <span class="font-mono text-muted">
        {wrapping()[0]}
        <button type="button" class={LINK_CLASS} onClick={() => open({ type: named() })}>
          {named()}
        </button>
        {wrapping()[1]}
      </span>
    );
  };

  const Deprecated = (deprecatedProps: { reason: string | null | undefined }) => (
    <Show when={deprecatedProps.reason}>
      {(reason) => (
        <span class="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
          <Badge tone="warning">{t("common.deprecated")}</Badge>
          <span class="min-w-0">{reason()}</span>
        </span>
      )}
    </Show>
  );

  const Arguments = (argumentsProps: { args: readonly GraphQLArgument[] }) => (
    <Show when={argumentsProps.args.length > 0}>
      <h4 class={HEADING_CLASS}>{t("docsExplorer.arguments")}</h4>
      <ul aria-label={t("docsExplorer.arguments")} class="m-0 flex list-none flex-col gap-2 px-2">
        <For each={argumentsProps.args}>
          {(argument) => (
            <li class="flex flex-col gap-0.5 text-[0.8125rem]">
              <span class="min-w-0 break-words">
                <span
                  class={`font-mono text-(--cm-variable) ${argument.deprecationReason ? "line-through" : ""}`}
                >
                  {argument.name}
                </span>
                <span class="text-muted">: </span>
                <TypeLink type={argument.type} />
                <Show when={argument.defaultValue !== undefined}>
                  <span class="font-mono text-muted">
                    {" "}
                    = {JSON.stringify(argument.defaultValue)}
                  </span>
                </Show>
              </span>
              <Show when={argument.description}>
                <span class="text-xs whitespace-pre-wrap text-muted">{argument.description}</span>
              </Show>
              <Deprecated reason={argument.deprecationReason} />
            </li>
          )}
        </For>
      </ul>
    </Show>
  );

  const FieldRow = (rowProps: { owner: string; field: AnyField }) => (
    <li>
      <button
        type="button"
        class={ROW_CLASS}
        onClick={() => open({ type: rowProps.owner, field: rowProps.field.name })}
      >
        <span class="max-w-full min-w-0 text-[0.8125rem] break-words">
          <span
            class={`font-mono text-(--cm-property) ${rowProps.field.deprecationReason ? "line-through" : ""}`}
          >
            {rowProps.field.name}
          </span>
          <Show when={"args" in rowProps.field && rowProps.field.args.length > 0}>
            <span class="font-mono text-muted">(…)</span>
          </Show>
          <span class="font-mono text-muted">: {String(rowProps.field.type)}</span>
        </span>
        <Show when={rowProps.field.description}>
          <span class="line-clamp-2 text-xs text-muted">{rowProps.field.description}</span>
        </Show>
        <Show when={rowProps.field.deprecationReason}>
          <Badge tone="warning">{t("common.deprecated")}</Badge>
        </Show>
      </button>
    </li>
  );

  const TypeView = (viewProps: { type: GraphQLNamedType }) => {
    const implementations = () =>
      isInterfaceType(viewProps.type)
        ? (props.schema?.getPossibleTypes(viewProps.type) ?? [])
        : isUnionType(viewProps.type)
          ? viewProps.type.getTypes()
          : [];
    const interfaces = () =>
      isObjectType(viewProps.type) || isInterfaceType(viewProps.type)
        ? viewProps.type.getInterfaces()
        : [];
    const values = (): readonly GraphQLEnumValue[] =>
      isEnumType(viewProps.type) ? viewProps.type.getValues() : [];
    return (
      <>
        <div class="flex flex-col gap-1.5 px-2 pt-1">
          <div class="flex min-w-0 items-center gap-2">
            <h3 class="m-0 min-w-0 font-mono text-sm font-semibold break-words">
              {viewProps.type.name}
            </h3>
            <Badge>{kindOf(viewProps.type)}</Badge>
          </div>
          <Show when={viewProps.type.description}>
            <p class="m-0 text-[0.8125rem] whitespace-pre-wrap text-muted">
              {viewProps.type.description}
            </p>
          </Show>
          <Show when={isScalarType(viewProps.type) && !viewProps.type.description}>
            <p class="m-0 text-[0.8125rem] text-muted">{t("docsExplorer.aScalarValue")}</p>
          </Show>
        </div>
        <Show when={interfaces().length > 0}>
          <h4 class={HEADING_CLASS}>{t("docsExplorer.implements")}</h4>
          <p class="m-0 flex flex-wrap gap-x-3 gap-y-1 px-2 text-[0.8125rem]">
            <For each={interfaces()}>{(type) => <TypeLink type={type} />}</For>
          </p>
        </Show>
        <Show when={fieldsOf(viewProps.type).length > 0}>
          <h4 class={HEADING_CLASS}>{t("common.fields")}</h4>
          <ul aria-label={t("common.fields")} class="m-0 flex list-none flex-col p-0">
            <For each={fieldsOf(viewProps.type)}>
              {(field) => <FieldRow owner={viewProps.type.name} field={field} />}
            </For>
          </ul>
        </Show>
        <Show when={values().length > 0}>
          <h4 class={HEADING_CLASS}>{t("docsExplorer.values")}</h4>
          <ul aria-label={t("docsExplorer.values")} class="m-0 flex list-none flex-col gap-2 px-2">
            <For each={values()}>
              {(value) => (
                <li class="flex flex-col gap-0.5 text-[0.8125rem]">
                  <span
                    class={`font-mono text-(--cm-number) ${value.deprecationReason ? "line-through" : ""}`}
                  >
                    {value.name}
                  </span>
                  <Show when={value.description}>
                    <span class="text-xs text-muted">{value.description}</span>
                  </Show>
                  <Deprecated reason={value.deprecationReason} />
                </li>
              )}
            </For>
          </ul>
        </Show>
        <Show when={implementations().length > 0}>
          <h4 class={HEADING_CLASS}>
            {isUnionType(viewProps.type)
              ? t("docsExplorer.possibleTypes")
              : t("docsExplorer.implementedBy")}
          </h4>
          <p class="m-0 flex flex-wrap gap-x-3 gap-y-1 px-2 text-[0.8125rem]">
            <For each={implementations()}>{(type) => <TypeLink type={type} />}</For>
          </p>
        </Show>
      </>
    );
  };

  const FieldView = (viewProps: { owner: GraphQLNamedType; field: AnyField }) => (
    <>
      <div class="flex flex-col gap-1.5 px-2 pt-1">
        <h3 class="m-0 font-mono text-sm font-semibold break-words">
          <span class="text-muted">{viewProps.owner.name}.</span>
          {viewProps.field.name}
        </h3>
        <p class="m-0 text-[0.8125rem]">
          <span class="text-muted">{t("common.type")}</span>
          <TypeLink type={viewProps.field.type} />
        </p>
        <Show when={viewProps.field.description}>
          <p class="m-0 text-[0.8125rem] whitespace-pre-wrap text-muted">
            {viewProps.field.description}
          </p>
        </Show>
        <Deprecated reason={viewProps.field.deprecationReason} />
      </div>
      <Show when={"args" in viewProps.field ? viewProps.field : undefined}>
        {(field) => <Arguments args={field().args} />}
      </Show>
    </>
  );

  const rootTypes = () =>
    [
      ["query", props.schema?.getQueryType()],
      ["mutation", props.schema?.getMutationType()],
      ["subscription", props.schema?.getSubscriptionType()],
    ] as const;

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="flex shrink-0 items-center gap-1.5 border-b border-line px-2 py-1.5">
        <IconButton
          icon="chevronRight"
          label={t("docsExplorer.back")}
          variant="ghost"
          size="sm"
          class="[&_svg]:rotate-180"
          disabled={stack().length === 0}
          onClick={() => setStack((entries) => entries.slice(0, -1))}
        />
        <label class="relative flex min-w-0 flex-1 items-center">
          <Icon name="search" class="pointer-events-none absolute start-2 size-3.5 text-muted" />
          <span class="sr-only">{t("docsExplorer.searchTheSchema")}</span>
          <input
            type="search"
            value={search()}
            onInput={(event) => setSearch(event.currentTarget.value)}
            placeholder={t("docsExplorer.searchTypesAndFields")}
            class="h-7 w-full min-w-0 rounded-md border border-line bg-surface pe-2 ps-7 text-[0.8125rem] outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-brand"
          />
        </label>
        <Show when={stack().length > 0}>
          <button
            type="button"
            class="shrink-0 rounded-md px-1.5 py-1 text-xs text-muted outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
            onClick={() => setStack([])}
          >
            {t("docsExplorer.root")}
          </button>
        </Show>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto p-2 pb-6">
        <Show
          when={props.schema}
          fallback={
            <EmptyState
              icon="fileText"
              title={t("docsExplorer.noSchemaYet")}
              description={t("docsExplorer.theDocsShowUpOnceThe")}
            />
          }
        >
          {(schema) => (
            <Show
              when={search().trim()}
              fallback={
                <Show
                  when={current()}
                  fallback={
                    <>
                      <h4 class={HEADING_CLASS}>{t("docsExplorer.rootTypes")}</h4>
                      <ul
                        aria-label={t("docsExplorer.rootTypes")}
                        class="m-0 flex list-none flex-col gap-1 px-2"
                      >
                        <For each={rootTypes()}>
                          {([operation, type]) => (
                            <Show when={type}>
                              {(root) => (
                                <li class="text-[0.8125rem]">
                                  <span class="font-mono text-(--cm-keyword)">{operation}</span>
                                  <span class="text-muted">: </span>
                                  <TypeLink type={root()} />
                                </li>
                              )}
                            </Show>
                          )}
                        </For>
                      </ul>
                      <h4 class={HEADING_CLASS}>{t("docsExplorer.allTypes")}</h4>
                      <ul
                        aria-label={t("docsExplorer.allTypes")}
                        class="m-0 flex list-none flex-col p-0"
                      >
                        <For each={types()}>
                          {(type) => (
                            <li>
                              <button
                                type="button"
                                class={`${ROW_CLASS} flex-row! items-center! gap-2!`}
                                onClick={() => open({ type: type.name })}
                              >
                                <span class="min-w-0 flex-1 truncate font-mono text-[0.8125rem] text-(--cm-type)">
                                  {type.name}
                                </span>
                                <span class="shrink-0 text-xs text-muted">{kindOf(type)}</span>
                              </button>
                            </li>
                          )}
                        </For>
                      </ul>
                    </>
                  }
                >
                  {(target) => (
                    <Show
                      when={schema().getType(target().type)}
                      fallback={
                        <p class="m-0 px-2 py-3 text-[0.8125rem] text-muted">
                          {t("docsExplorer.thisSchemaHasNoTypeNamed", { type: target().type })}
                        </p>
                      }
                    >
                      {(type) => (
                        <Show
                          when={fieldsOf(type()).find((field) => field.name === target().field)}
                          fallback={<TypeView type={type()} />}
                        >
                          {(field) => <FieldView owner={type()} field={field()} />}
                        </Show>
                      )}
                    </Show>
                  )}
                </Show>
              }
            >
              <ul
                aria-label={t("docsExplorer.searchResults")}
                class="m-0 flex list-none flex-col p-0"
              >
                <For
                  each={results()}
                  fallback={
                    <li class="px-2 py-3 text-[0.8125rem] text-muted">
                      {t("docsExplorer.nothingInTheSchemaMatches")}
                    </li>
                  }
                >
                  {(result) => (
                    <li>
                      <button type="button" class={ROW_CLASS} onClick={() => open(result)}>
                        <span class="max-w-full min-w-0 font-mono text-[0.8125rem] break-words">
                          <span class={result.field ? "text-muted" : "text-(--cm-type)"}>
                            {result.type}
                          </span>
                          <Show when={result.field}>
                            <span class="text-muted">.</span>
                            <span class="text-(--cm-property)">{result.field}</span>
                          </Show>
                        </span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          )}
        </Show>
      </div>
    </div>
  );
}
