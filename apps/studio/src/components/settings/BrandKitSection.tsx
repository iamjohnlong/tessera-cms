import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import {
  type BannedTerm,
  type BrandChecks,
  type BrandIssue,
  type BrandKit,
  type BrandLocale,
  createBrandLinter,
  isDeepEqual,
  type PreferredTerm,
} from "@tessera-cms/core";
import {
  Button,
  Card,
  CheckboxControl,
  Icon,
  IconButton,
  NumberField,
  SelectField,
  SwitchField,
  TextAreaField,
  TextField,
  tableClasses,
} from "@tessera-cms/ui";
import { Input } from "@ui-sdk/solid/input";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/solid/menu";
import { Textarea } from "@ui-sdk/solid/textarea";
import { toast } from "@ui-sdk/solid/toast";
import { type Accessor, createMemo, createSignal, For, Loading, Show } from "solid-js";
import { brandMarkClass } from "~/components/richtext/brandLint";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { FormError, RowsSkeleton, SettingsSection, ViewOnlyBadge } from "./parts";

/**
 * Settings → Brand kit (WF-06): the environment's voice, terms and style checks. AI features
 * write by it; the entry editor checks people's writing against its terms and checks, and can
 * refuse to publish banned terms. The preview lints pasted text with the kit being edited.
 */
export function BrandKitSection() {
  const workspace = useWorkspace();
  const kit = useQuery(() =>
    convexQuery(api.brandKit.get, { environmentId: workspace().environment._id }),
  );
  return (
    <SettingsSection
      id="brand-kit"
      title={t("brandKitSection.brandKit")}
      description={t("brandKitSection.howContentShouldSoundAndRead")}
      actions={
        <Show when={!workspace().permissions.includes("settings:write")}>
          <ViewOnlyBadge permission="settings:write" />
        </Show>
      }
    >
      <Loading fallback={<RowsSkeleton rows={6} />}>
        <Show when={kit.data}>{(saved) => <BrandKitForm saved={saved()} />}</Show>
      </Loading>
    </SettingsSection>
  );
}

/** A list item while it's edited; `key` tells rows apart and isn't saved. */
interface Row<T> {
  key: number;
  value: T;
}

interface LocaleDraft {
  locale: string;
  voice: string;
  bannedTerms: Row<BannedTerm>[];
  preferredTerms: Row<PreferredTerm>[];
  rules: Row<string>[];
  checks: BrandLocale["checks"];
}

interface Draft {
  voice: string;
  audience: string;
  dos: Row<string>[];
  donts: Row<string>[];
  bannedTerms: Row<BannedTerm>[];
  preferredTerms: Row<PreferredTerm>[];
  rules: Row<string>[];
  checks: BrandChecks;
  properNouns: Row<string>[];
  locales: Row<LocaleDraft>[];
  blockPublishOnBannedTerms: boolean;
}

let nextKey = 0;
const rows = <T,>(items: readonly T[]): Row<T>[] =>
  items.map((value) => ({ key: nextKey++, value }));

function toDraft(kit: BrandKit): Draft {
  return {
    voice: kit.voice,
    audience: kit.audience,
    dos: rows(kit.dos),
    donts: rows(kit.donts),
    bannedTerms: rows(kit.bannedTerms),
    preferredTerms: rows(kit.preferredTerms),
    rules: rows(kit.rules),
    checks: kit.checks,
    properNouns: rows(kit.properNouns),
    locales: rows(
      kit.locales.map((override) => ({
        ...override,
        bannedTerms: rows(override.bannedTerms),
        preferredTerms: rows(override.preferredTerms),
        rules: rows(override.rules),
      })),
    ),
    blockPublishOnBannedTerms: kit.blockPublishOnBannedTerms,
  };
}

const texts = (list: Row<string>[]) =>
  list.map((row) => row.value.trim()).filter((text) => text !== "");

/** Terms as the server keeps them: trimmed, without empty rows and empty extras. */
const bannedOf = (list: Row<BannedTerm>[]): BannedTerm[] =>
  list.flatMap(({ value }) =>
    value.term.trim()
      ? [
          {
            term: value.term.trim(),
            ...(value.replacement?.trim() ? { replacement: value.replacement.trim() } : {}),
            ...(value.reason?.trim() ? { reason: value.reason.trim() } : {}),
            ...(value.matchCase ? { matchCase: true } : {}),
          },
        ]
      : [],
  );
const preferredOf = (list: Row<PreferredTerm>[]): PreferredTerm[] =>
  list.flatMap(({ value }) =>
    value.use.trim() || value.avoid.trim()
      ? [
          {
            use: value.use.trim(),
            avoid: value.avoid.trim(),
            ...(value.matchCase ? { matchCase: true } : {}),
          },
        ]
      : [],
  );

/** The draft as the server stores it, so it compares equal to what was saved. */
function fromDraft(draft: Draft): BrandKit {
  return {
    voice: draft.voice.trim(),
    audience: draft.audience.trim(),
    dos: texts(draft.dos),
    donts: texts(draft.donts),
    bannedTerms: bannedOf(draft.bannedTerms),
    preferredTerms: preferredOf(draft.preferredTerms),
    rules: texts(draft.rules),
    checks: draft.checks,
    properNouns: texts(draft.properNouns),
    locales: draft.locales.map(({ value }) => ({
      locale: value.locale,
      voice: value.voice.trim(),
      bannedTerms: bannedOf(value.bannedTerms),
      preferredTerms: preferredOf(value.preferredTerms),
      rules: texts(value.rules),
      checks: value.checks,
    })),
    blockPublishOnBannedTerms: draft.blockPublishOnBannedTerms,
  };
}

const OXFORD_OPTIONS = [
  {
    value: "off",
    get label() {
      return t("brandKitSection.dontCheck");
    },
  },
  {
    value: "always",
    get label() {
      return t("brandKitSection.alwaysRedWhiteAndBlue");
    },
  },
  {
    value: "never",
    get label() {
      return t("brandKitSection.neverRedWhiteAndBlue");
    },
  },
];
const SPELLING_OPTIONS = [
  {
    value: "off",
    get label() {
      return t("brandKitSection.dontCheck");
    },
  },
  {
    value: "us",
    get label() {
      return t("brandKitSection.usColorOrganize");
    },
  },
  {
    value: "uk",
    get label() {
      return t("brandKitSection.ukColourOrganise");
    },
  },
];
const INHERIT = {
  value: "inherit",
  get label() {
    return t("brandKitSection.sameAsTheBaseKit");
  },
};
const ON_OFF_OPTIONS = [
  INHERIT,
  {
    value: "on",
    get label() {
      return t("common.on");
    },
  },
  {
    value: "off",
    get label() {
      return t("common.off");
    },
  },
];

const INPUT_CLASS = "h-8 w-full text-[0.8125rem]";

function BrandKitForm(props: { saved: BrandKit }) {
  const workspace = useWorkspace();
  const save = useConvexMutation(api.brandKit.save);
  const canEdit = () => workspace().permissions.includes("settings:write");
  const environment = () => workspace().environment;
  const [draft, setDraft] = createSignal(toDraft(props.saved));
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const value = createMemo(() => fromDraft(draft()));
  const dirty = () => !isDeepEqual(value(), props.saved);
  const patch = (next: Partial<Draft>) => setDraft({ ...draft(), ...next });
  const patchChecks = (next: Partial<BrandChecks>) =>
    patch({ checks: { ...draft().checks, ...next } });

  // Overrides are for configured locales, or their language (`en` for `en-GB`).
  const overridable = () => {
    const codes: string[] = [];
    for (const locale of environment().locales) {
      const language = locale.code.split("-")[0] ?? locale.code;
      for (const code of [locale.code, language]) if (!codes.includes(code)) codes.push(code);
    }
    return codes.filter((code) => !draft().locales.some((row) => row.value.locale === code));
  };
  const localeName = (code: string) =>
    environment().locales.find((locale) => locale.code === code)?.displayName ?? code;
  const updateLocale = (key: number, next: Partial<LocaleDraft>) =>
    patch({
      locales: draft().locales.map((row) =>
        row.key === key ? { key, value: { ...row.value, ...next } } : row,
      ),
    });

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      await save({ environmentId: environment()._id, kit: value() });
      toast(t("brandKitSection.savedTheBrandKit"));
    } catch (cause) {
      setError(toAppError(cause).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div class="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <form
        class="flex min-w-0 flex-col gap-5"
        aria-label={t("brandKitSection.brandKit")}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Card
          title={t("brandKitSection.voiceAndAudience")}
          description={t("brandKitSection.whoYouWriteForAndHow")}
        >
          <div class="flex flex-col gap-5">
            <TextAreaField
              label={t("brandKitSection.voiceAndTone")}
              description={t("brandKitSection.howContentShouldSoundPersonalityFormality")}
              rows={3}
              disabled={!canEdit()}
              value={draft().voice}
              onValueChange={(voice) => patch({ voice })}
            />
            <TextField
              label={t("brandKitSection.audience")}
              placeholder={t("brandKitSection.smallBusinessOwnersNewToE")}
              disabled={!canEdit()}
              value={draft().audience}
              onValueChange={(audience) => patch({ audience })}
            />
            <div class="grid gap-5 md:grid-cols-2">
              <StringList
                label={t("brandKitSection.do")}
                placeholder={t("brandKitSection.leadWithTheBenefit")}
                rows={draft().dos}
                onChange={(dos) => patch({ dos })}
                disabled={!canEdit()}
              />
              <StringList
                label={t("brandKitSection.dont")}
                placeholder={t("brandKitSection.useJargon")}
                rows={draft().donts}
                onChange={(donts) => patch({ donts })}
                disabled={!canEdit()}
              />
            </div>
          </div>
        </Card>

        <Card
          title={t("common.terms")}
          description={t("brandKitSection.wholeWordsInAnyCapitalizationUnless")}
        >
          <div class="flex flex-col gap-6">
            <BannedTerms
              rows={draft().bannedTerms}
              onChange={(bannedTerms) => patch({ bannedTerms })}
              disabled={!canEdit()}
            />
            <PreferredTerms
              rows={draft().preferredTerms}
              onChange={(preferredTerms) => patch({ preferredTerms })}
              disabled={!canEdit()}
            />
          </div>
        </Card>

        <Card
          title={t("brandKitSection.style")}
          description={t("brandKitSection.checksRunAsPeopleTypeFree")}
        >
          <div class="flex flex-col gap-5">
            <div class="grid gap-x-6 gap-y-4 md:grid-cols-2">
              <NumberField
                label={t("brandKitSection.longestSentenceWords")}
                description={t("brandKitSection.text0ForNoLimit")}
                disabled={!canEdit()}
                value={draft().checks.maxSentenceWords}
                onValueChange={(words) => patchChecks({ maxSentenceWords: words ?? 0 })}
              />
              <SelectField
                label={t("brandKitSection.spelling")}
                disabled={!canEdit()}
                options={SPELLING_OPTIONS}
                value={draft().checks.spelling}
                onValueChange={(spelling) =>
                  patchChecks({
                    spelling: spelling === "us" || spelling === "uk" ? spelling : "off",
                  })
                }
              />
              <SelectField
                label={t("brandKitSection.oxfordComma")}
                disabled={!canEdit()}
                options={OXFORD_OPTIONS}
                value={draft().checks.oxfordComma}
                onValueChange={(oxford) =>
                  patchChecks({
                    oxfordComma: oxford === "always" || oxford === "never" ? oxford : "off",
                  })
                }
              />
              <div class="flex flex-col justify-center gap-3">
                <SwitchField
                  label={t("brandKitSection.headingsInSentenceCase")}
                  disabled={!canEdit()}
                  checked={draft().checks.sentenceCaseHeadings}
                  onCheckedChange={(sentenceCaseHeadings) => patchChecks({ sentenceCaseHeadings })}
                />
                <SwitchField
                  label={t("brandKitSection.noExclamationMarks")}
                  disabled={!canEdit()}
                  checked={draft().checks.noExclamationMarks}
                  onCheckedChange={(noExclamationMarks) => patchChecks({ noExclamationMarks })}
                />
              </div>
            </div>
            <StringList
              label={t("brandKitSection.names")}
              description={t("brandKitSection.productNamesAndProperNounsThat")}
              placeholder="Tessera"
              rows={draft().properNouns}
              onChange={(properNouns) => patch({ properNouns })}
              disabled={!canEdit()}
            />
            <StringList
              label={t("brandKitSection.styleRules")}
              description={t("brandKitSection.anythingElseInYourOwnWords")}
              placeholder={t("brandKitSection.useNumeralsForNumbersOverNine")}
              rows={draft().rules}
              onChange={(rules) => patch({ rules })}
              disabled={!canEdit()}
            />
          </div>
        </Card>

        <Card
          title={t("brandKitSection.localeOverrides")}
          description={t("brandKitSection.extraVoiceTermsAndRulesFor")}
          actions={
            <Show when={canEdit() && overridable().length > 0}>
              <Menu>
                <MenuTrigger data-variant="ghost" data-size="sm">
                  <Icon name="plus" />
                  {t("brandKitSection.addOverride")}
                </MenuTrigger>
                <MenuContent align="end" class="min-w-44">
                  <For each={overridable()}>
                    {(code) => (
                      <MenuItem
                        onSelect={() =>
                          patch({
                            locales: [
                              ...draft().locales,
                              {
                                key: nextKey++,
                                value: {
                                  locale: code,
                                  voice: "",
                                  bannedTerms: [],
                                  preferredTerms: [],
                                  rules: [],
                                  checks: {},
                                },
                              },
                            ],
                          })
                        }
                      >
                        {localeName(code)} ({code})
                      </MenuItem>
                    )}
                  </For>
                </MenuContent>
              </Menu>
            </Show>
          }
        >
          <Show
            when={draft().locales.length > 0}
            fallback={
              <p class="m-0 text-[0.8125rem] text-muted">
                {t("brandKitSection.everyLocaleUsesTheBaseKit")}
              </p>
            }
          >
            <div class="flex flex-col gap-4">
              <For each={draft().locales} keyed={(row) => row.key}>
                {(row) => (
                  <section
                    class="flex flex-col gap-5 rounded-lg border border-line p-4"
                    aria-label={t("brandKitSection.overrideFor", { locale: row().value.locale })}
                  >
                    <header class="flex items-center justify-between gap-3">
                      <h3 class="m-0 flex items-center gap-2 text-sm font-semibold">
                        <Icon name="globe" class="size-4 text-muted" />
                        {localeName(row().value.locale)}
                        <code class="font-mono text-xs font-normal text-muted">
                          {row().value.locale}
                        </code>
                      </h3>
                      <Show when={canEdit()}>
                        <IconButton
                          icon="trash"
                          variant="ghost"
                          size="sm"
                          label={t("brandKitSection.removeTheOverride", {
                            locale: row().value.locale,
                          })}
                          onClick={() =>
                            patch({
                              locales: draft().locales.filter((other) => other.key !== row().key),
                            })
                          }
                        />
                      </Show>
                    </header>
                    <TextAreaField
                      label={t("brandKitSection.voice")}
                      description={t("brandKitSection.addedToTheBaseVoiceIn")}
                      rows={2}
                      disabled={!canEdit()}
                      value={row().value.voice}
                      onValueChange={(voice) => updateLocale(row().key, { voice })}
                    />
                    <div class="grid gap-x-6 gap-y-4 md:grid-cols-2">
                      <NumberField
                        label={t("brandKitSection.longestSentenceWords")}
                        description={t("brandKitSection.emptySameAsTheBaseKit")}
                        disabled={!canEdit()}
                        value={row().value.checks.maxSentenceWords ?? null}
                        onValueChange={(words) =>
                          updateLocale(row().key, {
                            checks: withCheck(
                              row().value.checks,
                              "maxSentenceWords",
                              words ?? undefined,
                            ),
                          })
                        }
                      />
                      <SelectField
                        label={t("brandKitSection.spelling")}
                        disabled={!canEdit()}
                        options={[INHERIT, ...SPELLING_OPTIONS]}
                        value={row().value.checks.spelling ?? "inherit"}
                        onValueChange={(spelling) =>
                          updateLocale(row().key, {
                            checks: withCheck(
                              row().value.checks,
                              "spelling",
                              spelling === "us" || spelling === "uk" || spelling === "off"
                                ? spelling
                                : undefined,
                            ),
                          })
                        }
                      />
                      <SelectField
                        label={t("brandKitSection.headingsInSentenceCase")}
                        disabled={!canEdit()}
                        options={ON_OFF_OPTIONS}
                        value={onOff(row().value.checks.sentenceCaseHeadings)}
                        onValueChange={(choice) =>
                          updateLocale(row().key, {
                            checks: withCheck(
                              row().value.checks,
                              "sentenceCaseHeadings",
                              choice === "inherit" ? undefined : choice === "on",
                            ),
                          })
                        }
                      />
                      <SelectField
                        label={t("brandKitSection.noExclamationMarks")}
                        disabled={!canEdit()}
                        options={ON_OFF_OPTIONS}
                        value={onOff(row().value.checks.noExclamationMarks)}
                        onValueChange={(choice) =>
                          updateLocale(row().key, {
                            checks: withCheck(
                              row().value.checks,
                              "noExclamationMarks",
                              choice === "inherit" ? undefined : choice === "on",
                            ),
                          })
                        }
                      />
                    </div>
                    <BannedTerms
                      rows={row().value.bannedTerms}
                      onChange={(bannedTerms) => updateLocale(row().key, { bannedTerms })}
                      disabled={!canEdit()}
                    />
                    <PreferredTerms
                      rows={row().value.preferredTerms}
                      onChange={(preferredTerms) => updateLocale(row().key, { preferredTerms })}
                      disabled={!canEdit()}
                    />
                    <StringList
                      label={t("brandKitSection.styleRules")}
                      placeholder={t("brandKitSection.addressReadersInformally")}
                      rows={row().value.rules}
                      onChange={(rules) => updateLocale(row().key, { rules })}
                      disabled={!canEdit()}
                    />
                  </section>
                )}
              </For>
            </div>
          </Show>
        </Card>

        <Card title={t("common.publishing")}>
          <SwitchField
            label={t("brandKitSection.blockPublishingOnBannedTerms")}
            description={t("brandKitSection.offBrandIssuesAreWarningsOnly")}
            disabled={!canEdit()}
            checked={draft().blockPublishOnBannedTerms}
            onCheckedChange={(blockPublishOnBannedTerms) => patch({ blockPublishOnBannedTerms })}
          />
        </Card>

        <FormError message={error()} />
        <Show when={canEdit()}>
          <div class="flex items-center justify-end gap-3">
            <Show when={dirty()}>
              <span class="text-xs text-muted">{t("common.unsavedChanges")}</span>
              <Button variant="ghost" onClick={() => setDraft(toDraft(props.saved))}>
                {t("common.discard")}
              </Button>
            </Show>
            <Button type="submit" variant="solid" disabled={saving() || !dirty()}>
              {t("brandKitSection.saveBrandKit")}
            </Button>
          </div>
        </Show>
      </form>
      <BrandPreview kit={value()} />
    </div>
  );
}

/** A check's override, or none (the base kit's) when `next` is undefined. */
function withCheck<K extends keyof BrandLocale["checks"]>(
  checks: BrandLocale["checks"],
  key: K,
  next: BrandLocale["checks"][K] | undefined,
): BrandLocale["checks"] {
  const { [key]: _, ...rest } = checks;
  return next === undefined ? rest : { ...rest, [key]: next };
}

const onOff = (value: boolean | undefined) =>
  value === undefined ? "inherit" : value ? "on" : "off";

/** A titled group of list rows, with an add button below. */
function ListGroup(props: {
  label: string;
  description?: string | undefined;
  children: JSX.Element;
  onAdd: () => void;
  addLabel: string;
  disabled: boolean;
}) {
  return (
    <fieldset class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <legend class="mb-2 flex flex-col gap-0.5 p-0">
        <span class="text-[0.8125rem] font-medium">{props.label}</span>
        <Show when={props.description}>
          <span class="text-xs text-muted">{props.description}</span>
        </Show>
      </legend>
      {props.children}
      <Show when={!props.disabled}>
        <div>
          <Button size="sm" variant="ghost" onClick={() => props.onAdd()}>
            <Icon name="plus" />
            {props.addLabel}
          </Button>
        </div>
      </Show>
    </fieldset>
  );
}

/** A list of short texts, one input per row. */
function StringList(props: {
  label: string;
  description?: string;
  placeholder: string;
  rows: Row<string>[];
  onChange: (rows: Row<string>[]) => void;
  disabled: boolean;
}) {
  return (
    <ListGroup
      label={props.label}
      description={props.description}
      addLabel={t("common.add")}
      disabled={props.disabled}
      onAdd={() => props.onChange([...props.rows, { key: nextKey++, value: "" }])}
    >
      <Show when={props.rows.length > 0}>
        <ul class="m-0 flex list-none flex-col gap-1.5 p-0">
          <For each={props.rows} keyed={(row) => row.key}>
            {(row) => (
              <li class="flex items-center gap-1.5">
                <Input
                  class={INPUT_CLASS}
                  aria-label={props.label}
                  placeholder={props.placeholder}
                  disabled={props.disabled}
                  value={row().value}
                  onValueChange={(text) =>
                    props.onChange(
                      props.rows.map((other) =>
                        other.key === row().key ? { key: other.key, value: text } : other,
                      ),
                    )
                  }
                />
                <Show when={!props.disabled}>
                  <IconButton
                    icon="x"
                    variant="ghost"
                    size="sm"
                    label={t("brandKitSection.remove", {
                      value: row().value || t("brandKitSection.item"),
                    })}
                    onClick={() =>
                      props.onChange(props.rows.filter((other) => other.key !== row().key))
                    }
                  />
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </ListGroup>
  );
}

/** Columns of a term table, with the row's cells. */
function TermTable<T>(props: {
  label: string;
  description: string;
  addLabel: string;
  /** Column headings with their width classes; the table's layout is fixed. */
  columns: { label: string; class: string }[];
  rows: Row<T>[];
  empty: T;
  onChange: (rows: Row<T>[]) => void;
  disabled: boolean;
  /** Builds the row's cells once; they read `row()` so typing doesn't re-create the inputs. */
  cells: (row: Accessor<Row<T>>, update: (patch: Partial<T>) => void) => JSX.Element;
  name: (row: Row<T>) => string;
}) {
  return (
    <ListGroup
      label={props.label}
      description={props.description}
      addLabel={props.addLabel}
      disabled={props.disabled}
      onAdd={() => props.onChange([...props.rows, { key: nextKey++, value: props.empty }])}
    >
      <div class={tableClasses.frame}>
        <table class={`${tableClasses.table} table-fixed`} aria-label={props.label}>
          <thead class={tableClasses.head}>
            <tr>
              <For each={props.columns}>
                {(column) => <th class={`${HEAD_CELL} ${column.class}`}>{column.label}</th>}
              </For>
              <th class={`${HEAD_CELL} w-10`}>
                <span class="sr-only">{t("common.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <For
              each={props.rows}
              keyed={(row) => row.key}
              fallback={
                <tr>
                  <td
                    colspan={props.columns.length + 1}
                    class={`${tableClasses.cell} text-center text-[0.8125rem] text-muted`}
                  >
                    {t("brandKitSection.noneYet")}
                  </td>
                </tr>
              }
            >
              {(row) => (
                <tr class={tableClasses.row}>
                  {props.cells(row, (next) =>
                    props.onChange(
                      props.rows.map((other) =>
                        other.key === row().key
                          ? { key: other.key, value: { ...other.value, ...next } }
                          : other,
                      ),
                    ),
                  )}
                  <td class="px-1 py-1.5 align-middle">
                    <Show when={!props.disabled}>
                      <IconButton
                        icon="x"
                        variant="ghost"
                        size="sm"
                        label={t("brandKitSection.remove2", {
                          name: props.name(row()) || t("brandKitSection.term"),
                        })}
                        onClick={() =>
                          props.onChange(props.rows.filter((other) => other.key !== row().key))
                        }
                      />
                    </Show>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
    </ListGroup>
  );
}

/** Cells of a term table: dense, and without `tableClasses` padding (it would win over ours). */
const HEAD_CELL = "px-2 py-2.5 font-medium whitespace-nowrap";
const CELL = "px-2 py-1.5 align-middle";

function BannedTerms(props: {
  rows: Row<BannedTerm>[];
  onChange: (rows: Row<BannedTerm>[]) => void;
  disabled: boolean;
}) {
  return (
    <TermTable<BannedTerm>
      label={t("brandKitSection.bannedTerms")}
      description={t("brandKitSection.neverUsedBannedTermsAreErrors")}
      addLabel={t("brandKitSection.addBannedTerm")}
      columns={[
        { label: t("common.term"), class: "w-[30%]" },
        { label: t("brandKitSection.writeInstead"), class: "w-[28%]" },
        { label: t("brandKitSection.why"), class: tableClasses.hideBelow.sm },
        { label: t("brandKitSection.matchCase"), class: "w-16 text-center whitespace-normal" },
      ]}
      rows={props.rows}
      empty={{ term: "" }}
      onChange={props.onChange}
      disabled={props.disabled}
      name={(row) => row.value.term}
      cells={(row, update) => (
        <>
          <td class={CELL}>
            <Input
              class={INPUT_CLASS}
              aria-label={t("brandKitSection.bannedTerm")}
              placeholder="utilize"
              disabled={props.disabled}
              value={row().value.term}
              onValueChange={(term) => update({ term })}
            />
          </td>
          <td class={CELL}>
            <Input
              class={INPUT_CLASS}
              aria-label={t("brandKitSection.writeInsteadOf", {
                term: row().value.term || t("brandKitSection.theTerm"),
              })}
              placeholder="use"
              disabled={props.disabled}
              value={row().value.replacement ?? ""}
              onValueChange={(replacement) => update({ replacement })}
            />
            {/* Narrow tables have no Why column: its input moves under this one. */}
            <Input
              class={`${INPUT_CLASS} mt-1.5 @md/table:hidden`}
              aria-label={t("brandKitSection.whyIsBanned", {
                term: row().value.term || t("brandKitSection.theTerm"),
              })}
              placeholder={t("brandKitSection.whyOptional")}
              disabled={props.disabled}
              value={row().value.reason ?? ""}
              onValueChange={(reason) => update({ reason })}
            />
          </td>
          <td class={`${CELL} ${tableClasses.hideBelow.sm}`}>
            <Input
              class={INPUT_CLASS}
              aria-label={t("brandKitSection.whyIsBanned", {
                term: row().value.term || t("brandKitSection.theTerm"),
              })}
              placeholder={t("brandKitSection.plainWords")}
              disabled={props.disabled}
              value={row().value.reason ?? ""}
              onValueChange={(reason) => update({ reason })}
            />
          </td>
          <td class={`${CELL} text-center`}>
            <CheckboxControl
              label={t("brandKitSection.matchCaseOf", {
                term: row().value.term || t("brandKitSection.theTerm"),
              })}
              disabled={props.disabled}
              checked={row().value.matchCase ?? false}
              onCheckedChange={(matchCase) => update({ matchCase })}
            />
          </td>
        </>
      )}
    />
  );
}

function PreferredTerms(props: {
  rows: Row<PreferredTerm>[];
  onChange: (rows: Row<PreferredTerm>[]) => void;
  disabled: boolean;
}) {
  return (
    <TermTable<PreferredTerm>
      label={t("brandKitSection.preferredTerms")}
      description={t("brandKitSection.useOneTermNotAnother")}
      addLabel={t("brandKitSection.addPreferredTerm")}
      columns={[
        { label: t("common.use"), class: "" },
        { label: t("brandKitSection.not"), class: "" },
        { label: t("brandKitSection.matchCase"), class: "w-16 text-center whitespace-normal" },
      ]}
      rows={props.rows}
      empty={{ use: "", avoid: "" }}
      onChange={props.onChange}
      disabled={props.disabled}
      name={(row) => row.value.avoid}
      cells={(row, update) => (
        <>
          <td class={CELL}>
            <Input
              class={INPUT_CLASS}
              aria-label={t("brandKitSection.preferredTerm")}
              placeholder={t("brandKitSection.signIn")}
              disabled={props.disabled}
              value={row().value.use}
              onValueChange={(use) => update({ use })}
            />
          </td>
          <td class={CELL}>
            <Input
              class={INPUT_CLASS}
              aria-label={t("brandKitSection.insteadOf", {
                use: row().value.use || t("brandKitSection.thePreferredTerm"),
              })}
              placeholder="login"
              disabled={props.disabled}
              value={row().value.avoid}
              onValueChange={(avoid) => update({ avoid })}
            />
          </td>
          <td class={`${CELL} text-center`}>
            <CheckboxControl
              label={t("brandKitSection.matchCaseOf2", {
                avoid: row().value.avoid || t("brandKitSection.theTerm"),
              })}
              disabled={props.disabled}
              checked={row().value.matchCase ?? false}
              onCheckedChange={(matchCase) => update({ matchCase })}
            />
          </td>
        </>
      )}
    />
  );
}

/** Paste text and see what the kit being edited flags, live. */
function BrandPreview(props: { kit: BrandKit }) {
  const workspace = useWorkspace();
  const [text, setText] = createSignal("");
  const [locale, setLocale] = createSignal(workspace().environment.defaultLocale);
  const [markdown, setMarkdown] = createSignal(true);
  const linter = createMemo(() => createBrandLinter(props.kit, locale()));
  const issues = createMemo(() => linter().text(text(), { markdown: markdown() }));
  // The text cut at every issue's ends; each piece knows the sentence or heading issue around it
  // (`outer`) and the term or mark issue on it (`inner`, errors first).
  const pieces = () => {
    const all = issues();
    const cuts = [...new Set([0, text().length, ...all.flatMap((i) => [i.from, i.to])])].sort(
      (a, b) => a - b,
    );
    return cuts.slice(1).map((end, index) => {
      const start = cuts[index] ?? 0;
      const covering = all.filter((issue) => issue.from <= start && end <= issue.to);
      const isRange = (issue: BrandIssue) =>
        issue.rule === "sentenceLength" || issue.rule === "headingCase";
      const words = covering.filter((issue) => !isRange(issue));
      return {
        text: text().slice(start, end),
        outer: covering.find(isRange),
        inner: words.find((issue) => issue.severity === "error") ?? words[0],
      };
    });
  };
  return (
    <Card
      title={t("common.preview")}
      description={t("brandKitSection.pasteTextToCheckItAgainst")}
      class="xl:sticky xl:top-16"
    >
      <div class="flex flex-col gap-3">
        <Show when={workspace().environment.locales.length > 1}>
          <SelectField
            label={t("common.locale")}
            options={workspace().environment.locales.map((option) => ({
              value: option.code,
              label: option.displayName,
            }))}
            value={locale()}
            onValueChange={(code) => code && setLocale(code)}
          />
        </Show>
        <SwitchField
          label="Markdown"
          description={t("brandKitSection.headingsAreCheckedAsHeadingsCode")}
          checked={markdown()}
          onCheckedChange={setMarkdown}
        />
        <Textarea
          aria-label={t("brandKitSection.textToCheck")}
          placeholder={"## Getting Started\nWe utilize the best tools!"}
          rows={5}
          class="text-[0.8125rem]"
          value={text()}
          onValueChange={setText}
        />
        <Show
          when={text().trim()}
          fallback={
            <p class="m-0 text-xs text-muted">{t("brandKitSection.issuesShowHereAsYouType")}</p>
          }
        >
          <p class="m-0 max-h-56 overflow-y-auto rounded-md bg-canvas p-2.5 text-[0.8125rem] leading-6 break-words whitespace-pre-wrap ring-1 ring-line ring-inset">
            <For each={pieces()}>
              {(piece) => {
                const inner = piece.inner ? (
                  <mark
                    class={`bg-transparent text-inherit ${brandMarkClass(piece.inner)}`}
                    title={piece.inner.message}
                  >
                    {piece.text}
                  </mark>
                ) : (
                  piece.text
                );
                return piece.outer ? (
                  <mark
                    class={`bg-transparent text-inherit ${brandMarkClass(piece.outer)}`}
                    title={piece.outer.message}
                  >
                    {inner}
                  </mark>
                ) : (
                  inner
                );
              }}
            </For>
          </p>
          <Show
            when={issues().length > 0}
            fallback={
              <p class="m-0 flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                <Icon name="circleCheck" class="size-3.5" />
                {t("brandKitSection.followsTheKitsChecks")}
              </p>
            }
          >
            <ul
              class="m-0 flex list-none flex-col gap-1.5 p-0 text-xs"
              aria-label={t("brandKitSection.issuesInThePreview")}
            >
              <For each={issues()}>
                {(issue) => (
                  <li class="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      class={`mt-1.5 size-1.5 shrink-0 rounded-full ${
                        issue.severity === "error" ? "bg-red-500" : "bg-amber-500"
                      }`}
                    />
                    <span class="min-w-0">
                      {issue.message}
                      <Show when={issue.suggestion !== undefined && issue.rule !== "headingCase"}>
                        <span class="text-muted"> → “{issue.suggestion}”</span>
                      </Show>
                    </span>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Show>
      </div>
    </Card>
  );
}
