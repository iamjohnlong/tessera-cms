import type { HostHandlers } from "@tessera-cms/app-sdk/host";
import type { AppLocation } from "@tessera-cms/app-sdk/manifest";
import type { AppContext, DialogSize, JsonValue } from "@tessera-cms/app-sdk/protocol";
import { createSignal } from "solid-js";
import type { InstalledApp } from "./apps";

/**
 * What apps open over the Studio: their dialogs, and the entry and asset pickers. Any app frame
 * asks through these functions; `AppOverlays` (mounted once in the project layout) shows them
 * and settles each request when it closes.
 */

export interface AppDialogRequest {
  key: number;
  app: InstalledApp;
  /** The opener's location: the dialog shares its context and capabilities. */
  location: AppLocation;
  path: string;
  title: string;
  locale: string;
  size: DialogSize;
  params: JsonValue;
  context: Pick<AppContext, "entry" | "selection">;
  handlers: HostHandlers;
  resolve: (result: JsonValue) => void;
}

export interface EntryPickRequest {
  modelIds: string[];
  multiple: boolean;
  title: string;
  resolve: (entryIds: string[]) => void;
}

export interface AssetPickRequest {
  multiple: boolean;
  mimeTypes: string[] | undefined;
  title: string;
  resolve: (assetIds: string[]) => void;
}

const [dialogs, setDialogs] = createSignal<AppDialogRequest[]>([]);
const [entryPick, setEntryPick] = createSignal<EntryPickRequest | null>(null);
const [assetPick, setAssetPick] = createSignal<AssetPickRequest | null>(null);
let nextKey = 1;

export { assetPick, dialogs, entryPick };

/** Opens a dialog of an app; resolves with what it closes with (null when dismissed). */
export function openAppDialog(request: Omit<AppDialogRequest, "key" | "resolve">) {
  return new Promise<JsonValue>((resolve) => {
    const key = nextKey++;
    setDialogs((open) => [...open, { ...request, key, resolve }]);
  });
}

/** Closes the dialog `key` with `result`. */
export function closeAppDialog(key: number, result: JsonValue) {
  const dialog = dialogs().find((candidate) => candidate.key === key);
  if (!dialog) return;
  setDialogs((open) => open.filter((candidate) => candidate.key !== key));
  dialog.resolve(result);
}

/** Opens the entry picker for an app; resolves with the chosen ids (none when cancelled). */
export function pickEntriesForApp(request: Omit<EntryPickRequest, "resolve">) {
  entryPick()?.resolve([]);
  return new Promise<string[]>((resolve) => setEntryPick({ ...request, resolve }));
}

export function settleEntryPick(entryIds: string[]) {
  const request = entryPick();
  setEntryPick(null);
  request?.resolve(entryIds);
}

/** Opens the asset picker for an app; resolves with the chosen ids (none when cancelled). */
export function pickAssetsForApp(request: Omit<AssetPickRequest, "resolve">) {
  assetPick()?.resolve([]);
  return new Promise<string[]>((resolve) => setAssetPick({ ...request, resolve }));
}

export function settleAssetPick(assetIds: string[]) {
  const request = assetPick();
  setAssetPick(null);
  request?.resolve(assetIds);
}
