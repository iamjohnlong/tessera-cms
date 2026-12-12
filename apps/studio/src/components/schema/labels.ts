import type { FieldGroupKind, FieldType, ModelKind } from "@tessera-cms/core";
import type { IconName } from "@tessera-cms/ui";
import { t } from "~/i18n";

export const KIND_LABELS: Record<ModelKind, string> = {
  get model() {
    return t("common.model");
  },
  get singleton() {
    return t("schemaLabels.singleton");
  },
  get component() {
    return t("common.component");
  },
};

/** How each kind of model reads in the schema list and the kind picker. */
export const KIND_META: Record<
  ModelKind,
  { icon: IconName; group: string; description: string; empty: string }
> = {
  model: {
    icon: "box",
    get group() {
      return t("common.models");
    },
    get description() {
      return t("schemaLabels.aCollectionOfEntriesLikePosts");
    },
    get empty() {
      return t("common.noModelsYet");
    },
  },
  component: {
    icon: "layers",
    get group() {
      return t("common.components");
    },
    get description() {
      return t("schemaLabels.aReusableGroupOfFieldsEmbedded");
    },
    get empty() {
      return t("schemaLabels.noComponentsYet");
    },
  },
  singleton: {
    icon: "appWindow",
    get group() {
      return t("schemaLabels.singletons");
    },
    get description() {
      return t("schemaLabels.exactlyOneEntryLikeSiteSettings");
    },
    get empty() {
      return t("schemaLabels.noSingletonsYet");
    },
  },
};

/** How each kind of field group reads in the builder and its kind picker. */
export const GROUP_KIND_META: Record<
  FieldGroupKind,
  { label: string; icon: IconName; description: string }
> = {
  tab: {
    get label() {
      return t("schemaLabels.tab");
    },
    icon: "columns",
    get description() {
      return t("schemaLabels.itsOwnTabAboveTheFields");
    },
  },
  section: {
    get label() {
      return t("schemaLabels.section");
    },
    icon: "list",
    get description() {
      return t("schemaLabels.aTitledBlockThatCanBe");
    },
  },
};

export const TYPE_LABELS: Record<FieldType, string> = {
  get string() {
    return t("schemaLabels.singleLineText");
  },
  get text() {
    return t("schemaLabels.multiLineText");
  },
  markdown: "Markdown",
  code: "Code",
  slug: "Slug",
  get richText() {
    return t("schemaLabels.richText");
  },
  get int() {
    return t("schemaLabels.integer");
  },
  get float() {
    return t("schemaLabels.float");
  },
  get boolean() {
    return t("schemaLabels.boolean");
  },
  get date() {
    return t("schemaLabels.date");
  },
  get datetime() {
    return t("schemaLabels.dateTime");
  },
  json: "JSON",
  color: "Color",
  get location() {
    return t("schemaLabels.location");
  },
  get enum() {
    return t("common.enumeration");
  },
  get reference() {
    return t("schemaLabels.reference");
  },
  get component() {
    return t("common.component");
  },
  get email() {
    return t("common.email");
  },
  url: "URL",
  get asset() {
    return t("common.asset");
  },
  get taxonomy() {
    return t("common.taxonomy");
  },
  get remote() {
    return t("schemaLabels.remoteData");
  },
  get externalReference() {
    return t("schemaLabels.externalReference");
  },
};

/** Colour families for type chips, so related types read as related. */
export const TYPE_TONES = {
  text: "bg-indigo-50 text-indigo-600 ring-indigo-200/80 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-400/20",
  number:
    "bg-emerald-50 text-emerald-600 ring-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/20",
  choice:
    "bg-amber-50 text-amber-600 ring-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/20",
  time: "bg-rose-50 text-rose-600 ring-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-400/20",
  relation:
    "bg-sky-50 text-sky-600 ring-sky-200/80 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-400/20",
  media:
    "bg-fuchsia-50 text-fuchsia-600 ring-fuchsia-200/80 dark:bg-fuchsia-500/15 dark:text-fuchsia-300 dark:ring-fuchsia-400/20",
  data: "bg-zinc-100 text-zinc-600 ring-zinc-200 dark:bg-white/8 dark:text-zinc-300 dark:ring-white/10",
};

/** The type picker's sections, in order. */
export const TYPE_GROUPS = {
  get text() {
    return t("schemaLabels.text");
  },
  get number() {
    return t("schemaLabels.numbersChoices");
  },
  get time() {
    return t("schemaLabels.datesPlaces");
  },
  get relation() {
    return t("schemaLabels.relationsMedia");
  },
  get data() {
    return t("schemaLabels.structuredData");
  },
} as const;

/** Each field type's icon, colour, picker section and one-line explanation. */
export const TYPE_META: Record<
  FieldType,
  {
    icon: IconName;
    tone: keyof typeof TYPE_TONES;
    group: keyof typeof TYPE_GROUPS;
    description: string;
  }
> = {
  string: {
    icon: "type",
    tone: "text",
    group: "text",
    get description() {
      return t("schemaLabels.titlesNamesShortText");
    },
  },
  text: {
    icon: "alignLeft",
    tone: "text",
    group: "text",
    get description() {
      return t("schemaLabels.plainParagraphs");
    },
  },
  richText: {
    icon: "alignLeft",
    tone: "text",
    group: "text",
    get description() {
      return t("schemaLabels.formattedTextWithEmbeds");
    },
  },
  markdown: {
    icon: "fileText",
    tone: "text",
    group: "text",
    get description() {
      return t("schemaLabels.textWrittenInMarkdown");
    },
  },
  slug: {
    icon: "globe",
    tone: "text",
    group: "text",
    get description() {
      return t("schemaLabels.urlFriendlyIdentifier");
    },
  },
  email: {
    icon: "send",
    tone: "text",
    group: "text",
    get description() {
      return t("schemaLabels.aValidatedEmailAddress");
    },
  },
  url: {
    icon: "externalLink",
    tone: "text",
    group: "text",
    get description() {
      return t("schemaLabels.aWebAddress");
    },
  },
  int: {
    icon: "hash",
    tone: "number",
    group: "number",
    get description() {
      return t("schemaLabels.wholeNumbers");
    },
  },
  float: {
    icon: "hash",
    tone: "number",
    group: "number",
    get description() {
      return t("schemaLabels.decimalNumbers");
    },
  },
  boolean: {
    icon: "toggleLeft",
    tone: "choice",
    group: "number",
    get description() {
      return t("schemaLabels.yesOrNo");
    },
  },
  enum: {
    icon: "list",
    tone: "choice",
    group: "number",
    get description() {
      return t("schemaLabels.oneOfAFixedSetOf");
    },
  },
  taxonomy: {
    icon: "tag",
    tone: "choice",
    group: "number",
    get description() {
      return t("schemaLabels.termsFromATaxonomyTree");
    },
  },
  color: {
    icon: "sparkles",
    tone: "choice",
    group: "number",
    get description() {
      return t("schemaLabels.aHexColour");
    },
  },
  date: {
    icon: "calendar",
    tone: "time",
    group: "time",
    get description() {
      return t("schemaLabels.aCalendarDay");
    },
  },
  datetime: {
    icon: "clock",
    tone: "time",
    group: "time",
    get description() {
      return t("schemaLabels.aMomentInUtc");
    },
  },
  location: {
    icon: "mapPin",
    tone: "time",
    group: "time",
    get description() {
      return t("schemaLabels.latitudeAndLongitude");
    },
  },
  reference: {
    icon: "link",
    tone: "relation",
    group: "relation",
    get description() {
      return t("schemaLabels.linksToOtherEntries");
    },
  },
  asset: {
    icon: "image",
    tone: "media",
    group: "relation",
    get description() {
      return t("schemaLabels.imagesVideoAndFiles");
    },
  },
  component: {
    icon: "layers",
    tone: "relation",
    group: "relation",
    get description() {
      return t("schemaLabels.embeddedGroupsOfFields");
    },
  },
  json: {
    icon: "braces",
    tone: "data",
    group: "data",
    get description() {
      return t("schemaLabels.anyJsonValue");
    },
  },
  code: {
    icon: "terminal",
    tone: "data",
    group: "data",
    get description() {
      return t("schemaLabels.sourceCodeInOneLanguageHighlighted");
    },
  },
  remote: {
    icon: "database",
    tone: "data",
    group: "data",
    get description() {
      return t("schemaLabels.dataFetchedFromARestOr");
    },
  },
  externalReference: {
    icon: "box",
    tone: "relation",
    group: "relation",
    get description() {
      return t("schemaLabels.aRecordPickedFromAnExternal");
    },
  },
};
