import { createSignal } from "solid-js";

/**
 * The kit's own words (labels of built-in controls, statuses) and the locale its dates use.
 * English by default; an app that translates its interface passes its own with `configureUi`.
 * `{label}` stands for the control's label.
 */
export interface UiStrings {
  cancel: string;
  dismiss: string;
  showPassword: string;
  decrease: string;
  increase: string;
  choose: string;
  chooseLabel: string;
  toggleSidebar: string;
  justNow: string;
  statusPublished: string;
  statusChanged: string;
  statusDraft: string;
  statusScheduled: string;
}

const ENGLISH: UiStrings = {
  cancel: "Cancel",
  dismiss: "Dismiss",
  showPassword: "Show password",
  decrease: "Decrease {label}",
  increase: "Increase {label}",
  choose: "Choose…",
  chooseLabel: "Choose {label}",
  toggleSidebar: "Toggle sidebar",
  justNow: "just now",
  statusPublished: "Published",
  statusChanged: "Changed",
  statusDraft: "Draft",
  statusScheduled: "Scheduled",
};

interface UiConfig {
  /** A BCP 47 tag for `Intl`; undefined follows the browser. */
  locale: string | undefined;
  strings: UiStrings;
}

const [config, setConfig] = createSignal<UiConfig>({ locale: undefined, strings: ENGLISH });

export function configureUi(next: UiConfig) {
  setConfig(next);
}

export const uiStrings = () => config().strings;
export const uiLocale = () => config().locale;

/** A string with its `{label}` filled in. */
export const withLabel = (template: string, label: string) => template.replace("{label}", label);
