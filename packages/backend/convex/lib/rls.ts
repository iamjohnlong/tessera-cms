import type { Value } from "convex/values";
import type { Doc, Id, TableNames } from "../_generated/dataModel";
import type { DatabaseReader, QueryCtx } from "../_generated/server";

/**
 * Row-level security state for one function call (SEC-13, docs/SECURITY.md): who is calling and
 * which projects they may reach, looked up once per call through the unwrapped database. The
 * rules in lib/rlsRules.ts ask it about every row a wrapped function (lib/functions.ts) reads
 * or writes.
 *
 * The caller is a signed-in user, the API tokens the function verified (`authenticateToken`), or
 * nobody. A project is reachable by its members, by instance owners and admins, and by a
 * verified token of that project.
 */
export class RowLevelSecurity {
  readonly #db: DatabaseReader;
  readonly #identity: () => Promise<string | null>;
  readonly #findToken: (db: DatabaseReader, secret: string) => Promise<Doc<"apiTokens"> | null>;
  #userId: Promise<string | null> | undefined;
  #instanceRole: Cached<Doc<"instanceMembers">["role"] | null> | undefined;
  /** Verified tokens by secret; an invalid secret maps to null. */
  readonly #tokens = new Map<string, Promise<Doc<"apiTokens"> | null>>();
  /** Whether the caller reaches a project, by project id. */
  readonly #projects = new Map<Id<"projects">, Cached<boolean>>();
  /** Bumped when the call gains memberships or a token: denied answers are looked at again. */
  #rechecks = 0;
  /** The project a row belongs to, by the id of a row other rows hang off (environment, entry, …). */
  readonly #owners = new Map<string, Promise<Id<"projects"> | null>>();

  constructor(args: {
    db: DatabaseReader;
    identity: () => Promise<string | null>;
    findToken: (db: DatabaseReader, secret: string) => Promise<Doc<"apiTokens"> | null>;
  }) {
    this.#db = args.db;
    this.#identity = args.identity;
    this.#findToken = args.findToken;
  }

  /** The signed-in user, or null. */
  userId(): Promise<string | null> {
    this.#userId ??= this.#identity();
    return this.#userId;
  }

  /** Whether the caller is an instance owner or admin. */
  async isInstanceAdmin(): Promise<boolean> {
    const role = await this.#role();
    return role === "owner" || role === "admin";
  }

  #role(): Promise<Doc<"instanceMembers">["role"] | null> {
    const cached = this.#instanceRole;
    if (cached?.recheck === this.#rechecks) return cached.value;
    const value = cached
      ? cached.value.then((held) =>
          held === "owner" || held === "admin" ? held : this.#lookupRole(),
        )
      : this.#lookupRole();
    this.#instanceRole = { value, recheck: this.#rechecks };
    return value;
  }

  async #lookupRole(): Promise<Doc<"instanceMembers">["role"] | null> {
    const userId = await this.userId();
    if (userId === null) return null;
    const member = await this.#db
      .query("instanceMembers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    return member?.role ?? null;
  }

  /** Whether the caller is signed in or has presented a valid API token. */
  async isAuthenticated(): Promise<boolean> {
    if ((await this.userId()) !== null) return true;
    return (await Promise.all(this.#tokens.values())).some((token) => token !== null);
  }

  /** Whether `userId` is the signed-in caller. */
  async isCaller(userId: string): Promise<boolean> {
    return (await this.userId()) === userId;
  }

  /**
   * Verifies an API token (lib/apiTokens.ts `authenticateToken`) and, when it's valid, lets the
   * call reach the token's project. Registered before its first await, so rules running in
   * parallel with the verification wait for it.
   */
  authenticateToken(secret: string): Promise<Doc<"apiTokens"> | null> {
    let token = this.#tokens.get(secret);
    if (!token) {
      token = this.#findToken(this.#db, secret);
      this.#tokens.set(secret, token);
      this.recheckDenied();
    }
    return token;
  }

  /** Whether the caller reaches the project with this id (any value: rows store it as data). */
  canAccessProject(projectId: Value | undefined): Promise<boolean> {
    const id = typeof projectId === "string" ? this.#db.normalizeId("projects", projectId) : null;
    if (id === null) return Promise.resolve(false);
    const cached = this.#projects.get(id);
    if (cached?.recheck === this.#rechecks) return cached.value;
    const value = cached
      ? cached.value.then((granted) => granted || this.#checkProject(id))
      : this.#checkProject(id);
    this.#projects.set(id, { value, recheck: this.#rechecks });
    return value;
  }

  async #checkProject(projectId: Id<"projects">): Promise<boolean> {
    const tokens = await Promise.all(this.#tokens.values());
    if (tokens.some((token) => token?.projectId === projectId)) return true;
    const userId = await this.userId();
    if (userId === null) return false;
    if (await this.isInstanceAdmin()) return true;
    const member = await this.#db
      .query("projectMembers")
      .withIndex("by_project_user", (q) => q.eq("projectId", projectId).eq("userId", userId))
      .unique();
    return member !== null;
  }

  /**
   * Whether the caller reaches the project of the `table` row with this id: for rows that hang
   * off an environment, an entry or another project-scoped row instead of naming the project.
   * A parent that's gone fails closed.
   */
  async canAccessParent(
    table: "environments" | "entries" | "remoteSources" | "contentFreezes",
    id: Value | undefined,
  ): Promise<boolean> {
    if (typeof id !== "string") return false;
    let owner = this.#owners.get(id);
    if (!owner) {
      const parentId = this.#db.normalizeId(table, id);
      owner = parentId
        ? this.#db.get(parentId).then((parent) => parent?.projectId ?? null)
        : Promise.resolve(null);
      this.#owners.set(id, owner);
    }
    return await this.canAccessProject(await owner);
  }

  /**
   * Records the project of a row other rows hang off as it's read, so their checks don't read it
   * again (and still work after the row is deleted later in the same call).
   */
  remember(id: Id<TableNames>, projectId: Id<"projects">): void {
    if (!this.#owners.has(id)) this.#owners.set(id, Promise.resolve(projectId));
  }

  /**
   * Makes the next checks look again at what the caller was denied: the call is adding
   * memberships or verified a token. Access it already had stays for the rest of the call, so
   * someone leaving a project can still record that they left.
   */
  recheckDenied(): void {
    this.#rechecks++;
  }

  /** Whether the instance has no members yet (the first one to join becomes its owner). */
  async isInstanceEmpty(): Promise<boolean> {
    return (await this.#db.query("instanceMembers").first()) === null;
  }
}

/** A cached answer, with the recheck it was given at. */
interface Cached<T> {
  value: Promise<T>;
  recheck: number;
}

/** The row-level security of a wrapped function's ctx (lib/functions.ts), if it has one. */
export function rlsOf(ctx: QueryCtx): RowLevelSecurity | undefined {
  return "rls" in ctx && ctx.rls instanceof RowLevelSecurity ? ctx.rls : undefined;
}
