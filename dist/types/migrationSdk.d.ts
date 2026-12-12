/**
 * Content migrations (`tessera migrate <file>`): a TypeScript module that default-exports
 * `defineMigration(...)`. Either a transform over one model's entries:
 *
 * ```ts
 * export default defineMigration({
 *   name: "2026-12-add-reading-time",
 *   model: "Post",
 *   transform: (entry) => ({ readingTime: Math.ceil(String(entry.data.body ?? "").split(/\s+/).length / 200) }),
 * });
 * ```
 *
 * or a script that walks and creates entries with the helpers it's given (`run`). Changes are
 * written to drafts through the normal write path, as the API token.
 */
/** Entry data by field apiId. */
export type EntryData = Record<string, unknown>;
/** One entry in one locale, as a transform sees it. */
export interface MigrationEntry {
    id: string;
    /** The model's apiId. */
    model: string;
    locale: string;
    /** The DRAFT's data in this locale: the locale-neutral fields plus the locale's own. */
    data: EntryData;
    /** The stages the entry is in, DRAFT included. */
    stages: string[];
    /** Published (in a stage other than DRAFT) with nothing unpublished in its draft. */
    unchanged: boolean;
    createdAt: string;
    updatedAt: string;
}
/**
 * What a transform returns: the fields to change (by apiId; `null` clears one), or nothing to
 * leave the entry alone. Values equal to the current ones are dropped, so returning the same
 * patch twice changes nothing the second time.
 */
export type MigrationPatch = EntryData | null | undefined;
export interface ForEachEntryOptions {
    /** Entries to skip, by what they hold in the locale at hand. */
    filter?: (entry: MigrationEntry) => boolean;
    /** The locales to visit; default every locale an entry has. */
    locales?: string[];
}
export interface CreateEntryOptions {
    /** Default: the environment's default locale. */
    locale?: string;
    /** Publish the new entry: true for PUBLISHED, or the stages. */
    publish?: boolean | string[];
}
export interface MigrationHelpers {
    /** Whether this is a dry run: nothing is written, every change is printed. */
    readonly dryRun: boolean;
    /** Visits a model's entries in each locale; what `fn` returns is merged into that draft. */
    forEachEntry(model: string, fn: (entry: MigrationEntry) => MigrationPatch | Promise<MigrationPatch>, options?: ForEachEntryOptions): Promise<void>;
    /** Creates an entry and returns its id; null in a dry run. */
    createEntry(model: string, data: EntryData, options?: CreateEntryOptions): Promise<string | null>;
    /** Prints a line in the migration's output. */
    log(message: string): void;
}
interface MigrationBase {
    /** Recorded per environment, so a migration runs once; default: the file name. */
    name?: string;
    description?: string;
    /**
     * Publish changed entries again to the stages they were in, when those held exactly the
     * draft before the migration (nothing else unpublished). Default false: changes stay drafts.
     */
    republish?: boolean;
}
/** Transforms one model's entries. */
export interface TransformMigration extends MigrationBase, ForEachEntryOptions {
    model: string;
    transform(entry: MigrationEntry): MigrationPatch | Promise<MigrationPatch>;
}
/** Runs a script with the helpers. */
export interface ScriptMigration extends MigrationBase {
    run(helpers: MigrationHelpers): Promise<void>;
}
export type Migration = TransformMigration | ScriptMigration;
export declare const defineMigration: <T extends Migration>(migration: T) => T;
export {};
