import type { AssetKind } from "@tessera-cms/core";
import { type Accessor, createEffect, createSignal, type Setter } from "solid-js";
import type { Id } from "~/lib/convex";

const SEARCH_DELAY_MS = 200;

export type KindFilter = AssetKind | "all";
/** Every folder, files outside folders, or one folder. */
export type FolderFilter = "all" | "root" | Id<"assetFolders">;

/** A saved search's filters, as `assetSearches` stores them. */
export interface SavedFilters {
  folderId?: Id<"assetFolders"> | "root";
  tags?: string[];
  kind?: AssetKind;
  text?: string;
  from?: number;
  to?: number;
}

/**
 * The asset library's filter state: kind, search text (debounced into `search`), folder, tags
 * and upload dates. The library page lifts it so the folder tree and saved searches share it;
 * pickers let the library make its own.
 */
export interface LibraryFilters {
  kind: Accessor<KindFilter>;
  setKind: Setter<KindFilter>;
  text: Accessor<string>;
  setText: Setter<string>;
  /** The text once typing pauses. */
  search: Accessor<string>;
  folder: Accessor<FolderFilter>;
  setFolder: (folder: FolderFilter) => void;
  tags: Accessor<string[]>;
  setTags: Setter<string[]>;
  /** Upload dates as `YYYY-MM-DD`, inclusive. */
  from: Accessor<string | null>;
  setFrom: Setter<string | null>;
  to: Accessor<string | null>;
  setTo: Setter<string | null>;
}

export function createLibraryFilters(options: {
  kind?: KindFilter;
  folder?: Accessor<FolderFilter>;
  setFolder?: (folder: FolderFilter) => void;
}): LibraryFilters {
  const [kind, setKind] = createSignal<KindFilter>(options.kind ?? "all");
  const [text, setText] = createSignal("");
  const [search, setSearch] = createSignal("");
  createEffect(text, (value) => {
    const timer = window.setTimeout(() => setSearch(value.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  });
  const [ownFolder, setOwnFolder] = createSignal<FolderFilter>("all");
  const [tags, setTags] = createSignal<string[]>([]);
  const [from, setFrom] = createSignal<string | null>(null);
  const [to, setTo] = createSignal<string | null>(null);
  return {
    kind,
    setKind,
    text,
    setText,
    search,
    folder: options.folder ?? ownFolder,
    setFolder: options.setFolder ?? setOwnFolder,
    tags,
    setTags,
    from,
    setFrom,
    to,
    setTo,
  };
}

/** Local midnight of a `YYYY-MM-DD` date, or its last millisecond with `end`. */
const dayTime = (day: string, end: boolean) =>
  new Date(`${day}T${end ? "23:59:59.999" : "00:00:00"}`).getTime();

/** The filters as `assets.list` arguments. */
export function listArgs(filters: LibraryFilters) {
  const kind = filters.kind();
  const folder = filters.folder();
  const from = filters.from();
  const to = filters.to();
  return {
    ...(kind !== "all" ? { kind } : {}),
    ...(filters.search() ? { search: filters.search() } : {}),
    ...(folder !== "all" ? { folderId: folder } : {}),
    ...(filters.tags().length > 0 ? { tags: filters.tags() } : {}),
    ...(from ? { from: dayTime(from, false) } : {}),
    ...(to ? { to: dayTime(to, true) } : {}),
  };
}

/** Whether any filter narrows the library. */
export const isFiltered = (filters: LibraryFilters) =>
  filters.search() !== "" ||
  filters.kind() !== "all" ||
  filters.folder() !== "all" ||
  filters.tags().length > 0 ||
  filters.from() !== null ||
  filters.to() !== null;

const dayOf = (time: number) => {
  const date = new Date(time);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** The current filters, as a saved search stores them. */
export function savedFiltersOf(filters: LibraryFilters): SavedFilters {
  const args = listArgs(filters);
  const text = filters.text().trim();
  return {
    ...(args.folderId ? { folderId: args.folderId } : {}),
    ...(args.tags ? { tags: args.tags } : {}),
    ...(args.kind ? { kind: args.kind } : {}),
    ...(text ? { text } : {}),
    ...(args.from !== undefined ? { from: args.from } : {}),
    ...(args.to !== undefined ? { to: args.to } : {}),
  };
}

/** Sets the filters to a saved search's. */
export function applySavedFilters(filters: LibraryFilters, saved: SavedFilters) {
  filters.setKind(saved.kind ?? "all");
  filters.setText(saved.text ?? "");
  filters.setFolder(saved.folderId ?? "all");
  filters.setTags(saved.tags ?? []);
  filters.setFrom(saved.from !== undefined ? dayOf(saved.from) : null);
  filters.setTo(saved.to !== undefined ? dayOf(saved.to) : null);
}

/** Clears every filter. */
export function clearFilters(filters: LibraryFilters) {
  applySavedFilters(filters, {});
}

/** The drag data type for assets dropped on folders. */
export const ASSET_DRAG_TYPE = "application/x-tessera-assets";
/** The drag data type for folders dropped on folders. */
export const FOLDER_DRAG_TYPE = "application/x-tessera-folder";
