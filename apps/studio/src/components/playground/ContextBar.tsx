import { Icon, type IconName, Toolbar } from "@tessera-cms/ui";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import { For, Show } from "solid-js";
import { t } from "~/i18n";
import type { Endpoint, Identity, PlaygroundContext, ReadContext } from "./model";

interface Choice {
  value: string;
  label: string;
}

const NONE = "__none";
const TRIGGER_CLASS = "h-7 max-w-52 min-w-0 gap-1.5 px-2 text-xs font-medium";

/** One compact control of the bar: an icon, the chosen value, and a listbox. */
function ContextSelect(props: {
  label: string;
  icon: IconName;
  value: string | null;
  /** What the trigger shows while nothing is chosen. */
  placeholder: string;
  choices: Choice[];
  onChange: (value: string | null) => void;
  disabled?: boolean;
  title?: string;
}) {
  const choices = () => [{ value: NONE, label: props.placeholder }, ...props.choices];
  return (
    <Select<string>
      value={props.value ?? NONE}
      onValueChange={(next) =>
        props.onChange(typeof next === "string" && next !== NONE ? next : null)
      }
      itemToLabel={(value) => choices().find((choice) => choice.value === value)?.label ?? value}
      disabled={props.disabled}
    >
      <SelectTrigger
        aria-label={props.label}
        title={props.title ?? props.label}
        class={TRIGGER_CLASS}
      >
        <Icon name={props.icon} class="size-3.5 shrink-0 text-muted" />
        <SelectValue class="min-w-0 truncate" />
        <Icon name="chevronDown" class="size-3 shrink-0 text-muted" />
      </SelectTrigger>
      <SelectContent>
        <For each={choices()}>
          {(choice) => <SelectItem value={choice.value}>{choice.label}</SelectItem>}
        </For>
      </SelectContent>
    </Select>
  );
}

/** A compact control choosing several values in order: the order they were picked in. */
function ContextMultiSelect(props: {
  label: string;
  icon: IconName;
  value: string[];
  placeholder: string;
  choices: Choice[];
  onChange: (value: string[]) => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <Select<string>
      multiple
      value={props.value}
      onValueChange={(next) => props.onChange(Array.isArray(next) ? next : [])}
      placeholder={props.placeholder}
      itemToLabel={(value) =>
        props.choices.find((choice) => choice.value === value)?.label ?? value
      }
      disabled={props.disabled}
    >
      <SelectTrigger
        aria-label={props.label}
        title={props.title ?? props.label}
        class={TRIGGER_CLASS}
      >
        <Icon name={props.icon} class="size-3.5 shrink-0 text-muted" />
        <SelectValue class="min-w-0 truncate" />
        <Icon name="chevronDown" class="size-3 shrink-0 text-muted" />
      </SelectTrigger>
      <SelectContent>
        <For each={props.choices}>
          {(choice) => <SelectItem value={choice.value}>{choice.label}</SelectItem>}
        </For>
      </SelectContent>
    </Select>
  );
}

/**
 * The read controls of a Content API request: environment or alias, stage, locale chain,
 * segments, release perspective and stega. Each becomes the argument or header the API takes
 * (see `applyContext` and `buildRequest`); controls the endpoint or identity can't use are off.
 */
export function ContextBar(props: {
  endpoint: Endpoint;
  identity: Identity;
  playground: PlaygroundContext;
  /** The chosen environment's apiId, or the alias it was chosen by. */
  environment: string;
  onEnvironment: (name: string) => void;
  context: ReadContext;
  onContext: (context: ReadContext) => void;
}) {
  const set = (patch: Partial<ReadContext>) => props.onContext({ ...props.context, ...patch });
  const environments = (): Choice[] => [
    ...props.playground.environments.map((environment) => ({
      value: environment.apiId,
      label: environment.apiId,
    })),
    ...props.playground.aliases.map((alias) => ({
      value: alias.name,
      label: `${alias.name} → ${alias.environment}`,
    })),
  ];
  const graphql = () => props.endpoint === "content";
  const tokenRun = () => props.identity.kind === "token";

  return (
    <Toolbar label={t("contextBar.readContext")}>
      <Select<string>
        value={props.environment}
        onValueChange={(next) => typeof next === "string" && props.onEnvironment(next)}
        itemToLabel={(value) =>
          environments().find((choice) => choice.value === value)?.label ?? value
        }
        disabled={tokenRun()}
      >
        <SelectTrigger
          aria-label={t("common.environment")}
          title={
            tokenRun()
              ? t("contextBar.aTokenReadsItsOwnEnvironment")
              : t("contextBar.environmentOrAlias")
          }
          class={TRIGGER_CLASS}
        >
          <Icon name="gitBranch" class="size-3.5 shrink-0 text-muted" />
          <SelectValue class="min-w-0 truncate" />
          <Icon name="chevronDown" class="size-3 shrink-0 text-muted" />
        </SelectTrigger>
        <SelectContent>
          <For each={environments()}>
            {(choice) => <SelectItem value={choice.value}>{choice.label}</SelectItem>}
          </For>
        </SelectContent>
      </Select>
      <ContextSelect
        label={t("common.stage")}
        icon="layers"
        value={props.context.stage}
        placeholder={t("contextBar.defaultStage")}
        choices={props.playground.stages.map((stage) => ({ value: stage, label: stage }))}
        onChange={(stage) => set({ stage })}
        title={t("contextBar.stageTheStageArgumentOfRoot")}
      />
      <ContextMultiSelect
        label={t("contextBar.localeChain")}
        icon="globe"
        value={props.context.locales}
        placeholder={t("contextBar.defaultLocales")}
        choices={props.playground.locales.map((locale) => ({
          value: locale.code,
          label: `${locale.displayName} (${locale.code})`,
        }))}
        onChange={(locales) => set({ locales })}
        title={t("contextBar.localeChainInTheOrderPicked")}
      />
      <Show when={props.playground.segments.length > 0}>
        <ContextMultiSelect
          label={t("common.segments")}
          icon="users"
          value={props.context.segments}
          placeholder={t("contextBar.noSegments")}
          choices={props.playground.segments.map((segment) => ({
            value: segment.apiId,
            label: segment.name,
          }))}
          onChange={(segments) => set({ segments })}
          title={t("contextBar.segmentsMostSpecificFirstTheSegments")}
        />
      </Show>
      <Show when={props.playground.releases.length > 0}>
        <ContextSelect
          label={t("contextBar.releasePerspective")}
          icon="send"
          value={props.context.release}
          placeholder={t("contextBar.noRelease")}
          choices={props.playground.releases.map((release) => ({
            value: release.id,
            label: release.name,
          }))}
          onChange={(release) => set({ release })}
          disabled={!graphql() || props.identity.kind === "public"}
          title={
            graphql()
              ? t("contextBar.readAsIfThisReleaseHad")
              : t("contextBar.releasePerspectivesAreAGraphqlArgument")
          }
        />
      </Show>
      <span
        class="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium aria-disabled:opacity-50"
        aria-disabled={!graphql() || props.identity.kind === "public" ? "true" : "false"}
        title={
          graphql()
            ? t("contextBar.stegaTextFieldsCarryInvisibleEdit")
            : t("contextBar.stegaAppliesToGraphqlReads")
        }
      >
        <Switch
          checked={props.context.stega}
          onCheckedChange={(stega) => set({ stega })}
          disabled={!graphql() || props.identity.kind === "public"}
          aria-label={t("contextBar.stega")}
        >
          <SwitchThumb />
        </Switch>
        {t("contextBar.stega")}
      </span>
    </Toolbar>
  );
}
