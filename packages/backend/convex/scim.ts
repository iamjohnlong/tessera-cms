import { ConvexError, v } from "convex/values";
import { components } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { generateSecret, hashToken, TOKEN_LOOKUP_LENGTH } from "./lib/apiTokens";
import {
  deactivateUser,
  ensureInstanceMember,
  instanceAudit,
  instanceMember,
  reactivateUser,
  requireInstanceAdmin,
  SCIM_ACTOR,
  syncGroupAccess,
} from "./lib/directory";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";
import {
  asRecord,
  GROUP_SCHEMA,
  listResponse,
  memberFromPath,
  memberValues,
  optionalString,
  pageOf,
  parseFilter,
  patchOperations,
  resourceTypes,
  ScimError,
  type ScimResponse,
  schemas,
  scimBoolean,
  serviceProviderConfig,
  USER_SCHEMA,
  userPath,
} from "./lib/scim";

/**
 * SCIM 2.0 provisioning (docs/SSO.md): tokens for the Organization page, and `handle`, which
 * runs one SCIM request for lib/scimHttp.ts inside one transaction. Users map to Zelto users
 * (deprovisioning deactivates; the record stays for audit attribution). Groups named
 * `zelto:<projectSlug>:<roleKey>` grant that project role (lib/directory.ts).
 */

export const SCIM_TOKEN_PREFIX = "zscim_";
/** SCIM tokens issued before the rename to Zelto start with `tscim_`; they keep working. */
const isScimTokenShaped = (token: string) =>
  token.startsWith(SCIM_TOKEN_PREFIX) || token.startsWith("tscim_");

const scimBaseUrl = () =>
  `${(process.env.CONVEX_SITE_URL ?? "http://127.0.0.1:3211").replace(/\/+$/, "")}/scim/v2`;

/** SCIM settings for the Organization page: the base URL and the tokens (never their secrets). */
export const settings = query({
  args: {},
  returns: v.object({
    baseUrl: v.string(),
    canEdit: v.boolean(),
    tokens: v.array(
      v.object({
        _id: v.id("scimTokens"),
        name: v.string(),
        prefix: v.string(),
        createdAt: v.number(),
        lastUsedAt: v.union(v.number(), v.null()),
      }),
    ),
  }),
  handler: async (ctx) => {
    const caller = await requireInstanceAdmin(ctx, { allowAdmin: true });
    const tokens = await ctx.db.query("scimTokens").order("desc").take(100);
    return {
      baseUrl: scimBaseUrl(),
      canEdit: caller.role === "owner",
      tokens: tokens.map((token) => ({
        _id: token._id,
        name: token.name,
        prefix: token.prefix,
        createdAt: token._creationTime,
        lastUsedAt: token.lastUsedAt ?? null,
      })),
    };
  },
});

/** Creates a SCIM token (instance owners). The secret is returned once and stored hashed. */
export const createToken = mutation({
  args: { name: v.string() },
  returns: v.object({ token: v.string() }),
  handler: async (ctx, { name }) => {
    const { userId } = await requireInstanceAdmin(ctx, { allowAdmin: false });
    const label = name.trim();
    if (!label) fail("VALIDATION_FAILED", "Name the token after the IdP that uses it");
    const token = generateSecret(SCIM_TOKEN_PREFIX);
    const tokenId = await ctx.db.insert("scimTokens", {
      name: label,
      prefix: token.slice(0, TOKEN_LOOKUP_LENGTH),
      hash: await hashToken(token),
      createdBy: userId,
    });
    await instanceAudit(ctx, {
      actorId: userId,
      action: "scimToken.create",
      targetType: "scimToken",
      targetId: tokenId,
      details: { name: label },
    });
    return { token };
  },
});

export const revokeToken = mutation({
  args: { tokenId: v.id("scimTokens") },
  returns: v.null(),
  handler: async (ctx, { tokenId }) => {
    const { userId } = await requireInstanceAdmin(ctx, { allowAdmin: false });
    const token = await ctx.db.get(tokenId);
    if (!token) fail("NOT_FOUND", "Token not found");
    await ctx.db.delete(tokenId);
    await instanceAudit(ctx, {
      actorId: userId,
      action: "scimToken.revoke",
      targetType: "scimToken",
      targetId: tokenId,
      details: { name: token.name },
    });
    return null;
  },
});

export async function findScimToken(
  ctx: QueryCtx,
  token: string,
): Promise<Doc<"scimTokens"> | null> {
  if (!isScimTokenShaped(token) || token.length <= TOKEN_LOOKUP_LENGTH) return null;
  const candidates = await ctx.db
    .query("scimTokens")
    .withIndex("by_prefix", (q) => q.eq("prefix", token.slice(0, TOKEN_LOOKUP_LENGTH)))
    .take(10);
  const hash = await hashToken(token);
  return candidates.find((candidate) => candidate.hash === hash) ?? null;
}

/** The attributes Zelto keeps for a SCIM user. */
interface UserFields {
  userName: string;
  externalId?: string;
  displayName?: string;
  givenName?: string;
  familyName?: string;
  emails: { value: string; type?: string; primary?: boolean }[];
  active: boolean;
}

function emailsOf(value: unknown): UserFields["emails"] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ScimError(400, "emails must be a list", "invalidValue");
  return value.map((item) => {
    const email = asRecord(item);
    const address = optionalString(email?.value, "emails.value");
    if (!address?.includes("@")) {
      throw new ScimError(400, "Each email needs a value", "invalidValue");
    }
    const type = optionalString(email?.type, "emails.type");
    return {
      value: address.trim(),
      ...(type ? { type } : {}),
      ...(email?.primary === undefined ? {} : { primary: scimBoolean(email.primary, "primary") }),
    };
  });
}

/** A User resource body (POST and PUT) as the fields Zelto keeps. */
function userFields(body: unknown): UserFields {
  const record = asRecord(body);
  if (!record) throw new ScimError(400, "Send a User resource", "invalidSyntax");
  const userName = optionalString(record.userName, "userName")?.trim();
  if (!userName) throw new ScimError(400, "userName is required", "invalidValue");
  const name = asRecord(record.name);
  const fields: UserFields = {
    userName,
    emails: emailsOf(record.emails),
    active: record.active === undefined ? true : scimBoolean(record.active, "active"),
  };
  setField(fields, "externalId", optionalString(record.externalId, "externalId"));
  setField(fields, "displayName", optionalString(record.displayName, "displayName"));
  setField(fields, "givenName", optionalString(name?.givenName, "name.givenName"));
  setField(fields, "familyName", optionalString(name?.familyName, "name.familyName"));
  return fields;
}

function setField(
  fields: UserFields,
  key: "externalId" | "displayName" | "givenName" | "familyName",
  value: string | undefined,
) {
  if (value === undefined) delete fields[key];
  else fields[key] = value;
}

/** The primary email (or the first), lowercased, for SSO linking. */
const primaryEmail = (emails: UserFields["emails"]) =>
  (emails.find((email) => email.primary) ?? emails[0])?.value.toLowerCase();

async function scimRow(ctx: MutationCtx, userId: string) {
  return await ctx.db
    .query("scimUsers")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
}

/** The user `id` names, when it is an instance member whose SCIM resource wasn't deleted. */
async function findUser(ctx: MutationCtx, id: string) {
  const userId = ctx.db.normalizeId("users", id);
  if (!userId || !(await ctx.db.get(userId))) return null;
  const member = await instanceMember(ctx, userId);
  const row = await scimRow(ctx, userId);
  if (!member || row?.deletedAt !== undefined) return null;
  return { userId: userId as string, row };
}

async function currentFields(
  ctx: MutationCtx,
  userId: string,
  row: Doc<"scimUsers"> | null,
): Promise<UserFields> {
  const member = await instanceMember(ctx, userId);
  const active = member?.deactivatedAt === undefined;
  if (row) {
    const fields: UserFields = { userName: row.userName, emails: row.emails, active };
    setField(fields, "externalId", row.externalId);
    setField(fields, "displayName", row.displayName);
    setField(fields, "givenName", row.givenName);
    setField(fields, "familyName", row.familyName);
    return fields;
  }
  const username = await ctx.runQuery(components.authUsername.public.getUsername, { userId });
  const identities = await ctx.db
    .query("authIdentities")
    .withIndex("by_user_method", (q) => q.eq("userId", userId))
    .collect();
  const emails = [...new Set(identities.flatMap((identity) => identity.email ?? []))];
  return {
    userName: username ?? userId,
    emails: emails.map((value, index) => ({ value, primary: index === 0 })),
    active,
  };
}

async function userResource(ctx: MutationCtx, userId: string, row: Doc<"scimUsers"> | null) {
  const fields = await currentFields(ctx, userId, row);
  const user = await ctx.db.get(userId as Id<"users">);
  const created = user?._creationTime ?? Date.now();
  const groupRows = await ctx.db
    .query("scimGroupMembers")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  const groups = [];
  for (const groupRow of groupRows) {
    const group = await ctx.db.get(groupRow.groupId);
    if (group) {
      groups.push({
        value: group._id,
        display: group.displayName,
        $ref: `${scimBaseUrl()}/Groups/${group._id}`,
      });
    }
  }
  const formatted = [fields.givenName, fields.familyName].filter(Boolean).join(" ");
  return {
    schemas: [USER_SCHEMA],
    id: userId,
    ...(fields.externalId ? { externalId: fields.externalId } : {}),
    userName: fields.userName,
    ...(fields.givenName || fields.familyName
      ? {
          name: {
            ...(fields.givenName ? { givenName: fields.givenName } : {}),
            ...(fields.familyName ? { familyName: fields.familyName } : {}),
            formatted,
          },
        }
      : {}),
    ...(fields.displayName ? { displayName: fields.displayName } : {}),
    emails: fields.emails,
    active: fields.active,
    groups,
    meta: {
      resourceType: "User",
      created: new Date(created).toISOString(),
      lastModified: new Date(row?.updatedAt ?? created).toISOString(),
      location: `${scimBaseUrl()}/Users/${userId}`,
    },
  };
}

/** Writes `fields` for a user: username, SCIM attributes, and activation. */
async function saveUser(
  ctx: MutationCtx,
  userId: string,
  row: Doc<"scimUsers"> | null,
  fields: UserFields,
  actorId: string,
): Promise<void> {
  const before = await currentFields(ctx, userId, row);
  const taken = await scimUserByName(ctx, fields.userName);
  if (taken && taken.userId !== userId) {
    throw new ScimError(409, `userName "${fields.userName}" is taken`, "uniqueness");
  }
  const renamed = await ctx.runMutation(components.authUsername.public.setUsername, {
    userId,
    username: fields.userName,
  });
  if (!renamed.success) {
    throw renamed.userError.error === "USERNAME_TAKEN"
      ? new ScimError(409, `userName "${fields.userName}" is taken`, "uniqueness")
      : new ScimError(400, `userName is invalid (${renamed.userError.error})`, "invalidValue");
  }
  const email = primaryEmail(fields.emails);
  const values = {
    userId,
    userName: fields.userName,
    userNameKey: fields.userName.toLowerCase(),
    externalId: fields.externalId,
    displayName: fields.displayName,
    givenName: fields.givenName,
    familyName: fields.familyName,
    emails: fields.emails,
    email,
    active: fields.active,
    deletedAt: undefined,
    updatedAt: Date.now(),
  };
  if (row) await ctx.db.replace(row._id, values);
  else await ctx.db.insert("scimUsers", values);
  if (before.active && !fields.active) await deactivateUser(ctx, userId, actorId, "scim");
  if (!before.active && fields.active) await reactivateUser(ctx, userId, actorId);
}

async function scimUserByName(ctx: MutationCtx, userName: string) {
  return await ctx.db
    .query("scimUsers")
    .withIndex("by_userName", (q) => q.eq("userNameKey", userName.toLowerCase()))
    .first();
}

/** Applies one PATCH operation to a user's fields. */
function patchUser(fields: UserFields, path: string, op: string, value: unknown): void {
  const attribute = userPath(path);
  const typed = /^emails\[\s*type\s+eq\s+"([^"]+)"\s*\]/i.exec(path)?.[1];
  const remove = op === "remove";
  switch (attribute) {
    case "active":
      if (remove) throw new ScimError(400, "active can't be removed", "mutability");
      fields.active = scimBoolean(value, "active");
      return;
    case "userName": {
      const userName = remove ? undefined : optionalString(value, "userName")?.trim();
      if (!userName) throw new ScimError(400, "userName is required", "mutability");
      fields.userName = userName;
      return;
    }
    case "externalId":
    case "displayName":
      setField(fields, attribute, remove ? undefined : optionalString(value, attribute));
      return;
    case "name.givenName":
      setField(fields, "givenName", remove ? undefined : optionalString(value, attribute));
      return;
    case "name.familyName":
      setField(fields, "familyName", remove ? undefined : optionalString(value, attribute));
      return;
    case "name.formatted":
      return;
    case "name": {
      const name = asRecord(value);
      setField(fields, "givenName", remove ? undefined : optionalString(name?.givenName, "name"));
      setField(fields, "familyName", remove ? undefined : optionalString(name?.familyName, "name"));
      return;
    }
    case "emails": {
      if (typed !== undefined) {
        const address = remove ? undefined : optionalString(value, path);
        const rest = fields.emails.filter((email) => email.type !== typed);
        fields.emails = address
          ? [...rest, { value: address, type: typed, primary: rest.length === 0 }]
          : rest;
        return;
      }
      const emails = remove ? [] : emailsOf(Array.isArray(value) ? value : [value]);
      fields.emails = op === "add" ? [...fields.emails, ...emails] : emails;
      return;
    }
  }
}

async function groupResource(ctx: MutationCtx, group: Doc<"scimGroups">, withMembers: boolean) {
  const rows = withMembers
    ? await ctx.db
        .query("scimGroupMembers")
        .withIndex("by_group", (q) => q.eq("groupId", group._id))
        .collect()
    : [];
  const members = [];
  for (const row of rows) {
    const display = await ctx.runQuery(components.authUsername.public.getUsername, {
      userId: row.userId,
    });
    members.push({
      value: row.userId,
      ...(display ? { display } : {}),
      $ref: `${scimBaseUrl()}/Users/${row.userId}`,
    });
  }
  return {
    schemas: [GROUP_SCHEMA],
    id: group._id,
    displayName: group.displayName,
    ...(group.externalId ? { externalId: group.externalId } : {}),
    ...(withMembers ? { members } : {}),
    meta: {
      resourceType: "Group",
      created: new Date(group._creationTime).toISOString(),
      lastModified: new Date(group.updatedAt).toISOString(),
      location: `${scimBaseUrl()}/Groups/${group._id}`,
    },
  };
}

async function findGroup(ctx: MutationCtx, id: string) {
  const groupId = ctx.db.normalizeId("scimGroups", id);
  const group = groupId ? await ctx.db.get(groupId) : null;
  if (!group) throw new ScimError(404, `Group ${id} not found`);
  return group;
}

/** Validates member ids: each must be a user of this instance. */
async function checkMembers(ctx: MutationCtx, userIds: string[]): Promise<string[]> {
  const unique = [...new Set(userIds)];
  for (const id of unique) {
    if (!(await findUser(ctx, id))) throw new ScimError(400, `No user ${id}`, "invalidValue");
  }
  return unique;
}

/** Sets a group's name, external id and members, then syncs the access of everyone affected. */
async function saveGroup(
  ctx: MutationCtx,
  group: Doc<"scimGroups">,
  next: { displayName: string; externalId?: string; members: string[] },
  actorId: string,
): Promise<void> {
  const rows = await ctx.db
    .query("scimGroupMembers")
    .withIndex("by_group", (q) => q.eq("groupId", group._id))
    .collect();
  const sameName = await ctx.db
    .query("scimGroups")
    .withIndex("by_displayName", (q) => q.eq("displayName", next.displayName))
    .first();
  if (sameName && sameName._id !== group._id) {
    throw new ScimError(409, `A group "${next.displayName}" exists`, "uniqueness");
  }
  const members = await checkMembers(ctx, next.members);
  await ctx.db.patch(group._id, {
    displayName: next.displayName,
    externalId: next.externalId,
    updatedAt: Date.now(),
  });
  const before = rows.map((row) => row.userId);
  for (const row of rows) if (!members.includes(row.userId)) await ctx.db.delete(row._id);
  for (const userId of members) {
    if (!before.includes(userId)) {
      await ctx.db.insert("scimGroupMembers", { groupId: group._id, userId });
    }
  }
  const renamed = group.displayName !== next.displayName;
  const affected = renamed
    ? new Set([...before, ...members])
    : new Set([
        ...before.filter((userId) => !members.includes(userId)),
        ...members.filter((userId) => !before.includes(userId)),
      ]);
  for (const userId of affected) await syncGroupAccess(ctx, userId, actorId);
  await instanceAudit(ctx, {
    actorId,
    action: "group.update",
    targetType: "group",
    targetId: group._id,
    details: {
      displayName: next.displayName,
      added: members.filter((userId) => !before.includes(userId)),
      removed: before.filter((userId) => !members.includes(userId)),
    },
  });
}

async function usersResponse(ctx: MutationCtx, params: URLSearchParams): Promise<ScimResponse> {
  const { startIndex, count } = pageOf(params);
  const filter = params.get("filter");
  let userIds: string[];
  if (filter) {
    const { attribute, value } = parseFilter(filter, [
      "userName",
      "externalId",
      "emails.value",
      "emails",
      "id",
    ]);
    const matches = new Set<string>();
    if (attribute === "userName") {
      const row = await scimUserByName(ctx, value);
      if (row) matches.add(row.userId);
      else {
        const userId = await ctx.runQuery(components.authUsername.public.getUserIdByUsername, {
          username: value,
        });
        if (userId) matches.add(userId);
      }
    } else if (attribute === "externalId") {
      const row = await ctx.db
        .query("scimUsers")
        .withIndex("by_externalId", (q) => q.eq("externalId", value))
        .first();
      if (row) matches.add(row.userId);
    } else if (attribute === "id") {
      matches.add(value);
    } else {
      const email = value.toLowerCase();
      for (const row of await ctx.db
        .query("scimUsers")
        .withIndex("by_email", (q) => q.eq("email", email))
        .take(10)) {
        matches.add(row.userId);
      }
      for (const identity of await ctx.db
        .query("authIdentities")
        .withIndex("by_email", (q) => q.eq("email", email))
        .take(10)) {
        matches.add(identity.userId);
      }
    }
    userIds = [...matches];
  } else {
    userIds = (await ctx.db.query("instanceMembers").take(5000)).map((member) => member.userId);
  }
  const found = [];
  for (const id of userIds) {
    const user = await findUser(ctx, id);
    if (user) found.push(user);
  }
  const page = found.slice(startIndex - 1, startIndex - 1 + count);
  const resources = [];
  for (const user of page) resources.push(await userResource(ctx, user.userId, user.row));
  return { status: 200, body: listResponse(resources, found.length, startIndex) };
}

async function handleUsers(
  ctx: MutationCtx,
  request: { method: string; id?: string; params: URLSearchParams; body: unknown },
  actorId: string,
): Promise<ScimResponse> {
  const { method, id, body } = request;
  if (!id) {
    if (method === "GET") return await usersResponse(ctx, request.params);
    if (method !== "POST") throw new ScimError(405, `${method} /Users isn't supported`);
    const fields = userFields(body);
    const previous = await scimUserByName(ctx, fields.userName);
    if (previous && previous.deletedAt === undefined) {
      throw new ScimError(409, `userName "${fields.userName}" exists`, "uniqueness");
    }
    let userId = previous?.userId;
    if (!userId) {
      const holder = await ctx.runQuery(components.authUsername.public.getUserIdByUsername, {
        username: fields.userName,
      });
      if (holder) {
        throw new ScimError(
          409,
          `userName "${fields.userName}" belongs to an existing user; match it with a filter`,
          "uniqueness",
        );
      }
      userId = await ctx.db.insert("users", {});
      const connection = await ctx.db.query("ssoConnections").first();
      await ensureInstanceMember(ctx, userId, connection?.defaultRole ?? "member");
    }
    await saveUser(ctx, userId, previous, { ...fields, active: true }, actorId);
    if (!fields.active) await deactivateUser(ctx, userId, actorId, "scim");
    await instanceAudit(ctx, {
      actorId,
      action: "user.provision",
      targetType: "user",
      targetId: userId,
      details: { userName: fields.userName, source: "scim" },
    });
    return { status: 201, body: await userResource(ctx, userId, await scimRow(ctx, userId)) };
  }

  const user = await findUser(ctx, id);
  if (!user) throw new ScimError(404, `User ${id} not found`);
  const { userId, row } = user;
  switch (method) {
    case "GET":
      return { status: 200, body: await userResource(ctx, userId, row) };
    case "PUT":
      await saveUser(ctx, userId, row, userFields(body), actorId);
      break;
    case "PATCH": {
      const fields = await currentFields(ctx, userId, row);
      for (const operation of patchOperations(body)) {
        if (operation.path) {
          patchUser(fields, operation.path, operation.op, operation.value);
          continue;
        }
        const values = asRecord(operation.value);
        if (!values) throw new ScimError(400, "A PATCH without path needs an object value");
        for (const [key, value] of Object.entries(values)) {
          if (key === "schemas") continue;
          patchUser(fields, key, operation.op, value);
        }
      }
      await saveUser(ctx, userId, row, fields, actorId);
      break;
    }
    case "DELETE": {
      await deactivateUser(ctx, userId, actorId, "scim");
      const fields = await currentFields(ctx, userId, row);
      if (row) await ctx.db.patch(row._id, { active: false, deletedAt: Date.now() });
      else {
        await ctx.db.insert("scimUsers", {
          userId,
          userName: fields.userName,
          userNameKey: fields.userName.toLowerCase(),
          emails: fields.emails,
          active: false,
          deletedAt: Date.now(),
          updatedAt: Date.now(),
        });
      }
      await instanceAudit(ctx, {
        actorId,
        action: "user.delete",
        targetType: "user",
        targetId: userId,
        details: { userName: fields.userName },
      });
      return { status: 204, body: null };
    }
    default:
      throw new ScimError(405, `${method} /Users/{id} isn't supported`);
  }
  await instanceAudit(ctx, {
    actorId,
    action: "user.update",
    targetType: "user",
    targetId: userId,
    details: { method },
  });
  return { status: 200, body: await userResource(ctx, userId, await scimRow(ctx, userId)) };
}

async function handleGroups(
  ctx: MutationCtx,
  request: { method: string; id?: string; params: URLSearchParams; body: unknown },
  actorId: string,
): Promise<ScimResponse> {
  const { method, id, params, body } = request;
  const withMembers = !/\bmembers\b/i.test(params.get("excludedAttributes") ?? "");
  if (!id) {
    if (method === "GET") {
      const { startIndex, count } = pageOf(params);
      const filter = params.get("filter");
      let groups: Doc<"scimGroups">[];
      if (filter) {
        const { attribute, value } = parseFilter(filter, ["displayName", "externalId"]);
        groups =
          attribute === "displayName"
            ? await ctx.db
                .query("scimGroups")
                .withIndex("by_displayName", (q) => q.eq("displayName", value))
                .take(10)
            : await ctx.db
                .query("scimGroups")
                .withIndex("by_externalId", (q) => q.eq("externalId", value))
                .take(10);
      } else {
        groups = await ctx.db.query("scimGroups").take(5000);
      }
      const resources = [];
      for (const group of groups.slice(startIndex - 1, startIndex - 1 + count)) {
        resources.push(await groupResource(ctx, group, withMembers));
      }
      return { status: 200, body: listResponse(resources, groups.length, startIndex) };
    }
    if (method !== "POST") throw new ScimError(405, `${method} /Groups isn't supported`);
    const record = asRecord(body);
    const displayName = optionalString(record?.displayName, "displayName")?.trim();
    if (!displayName) throw new ScimError(400, "displayName is required", "invalidValue");
    const exists = await ctx.db
      .query("scimGroups")
      .withIndex("by_displayName", (q) => q.eq("displayName", displayName))
      .first();
    if (exists) throw new ScimError(409, `A group "${displayName}" exists`, "uniqueness");
    const externalId = optionalString(record?.externalId, "externalId");
    const members = await checkMembers(ctx, memberValues(record?.members));
    const groupId = await ctx.db.insert("scimGroups", {
      displayName,
      ...(externalId ? { externalId } : {}),
      updatedAt: Date.now(),
    });
    for (const userId of members) await ctx.db.insert("scimGroupMembers", { groupId, userId });
    for (const userId of members) await syncGroupAccess(ctx, userId, actorId);
    await instanceAudit(ctx, {
      actorId,
      action: "group.create",
      targetType: "group",
      targetId: groupId,
      details: { displayName, members },
    });
    const group = await ctx.db.get(groupId);
    if (!group) throw new ScimError(500, "The group vanished");
    return { status: 201, body: await groupResource(ctx, group, true) };
  }

  const group = await findGroup(ctx, id);
  switch (method) {
    case "GET":
      return { status: 200, body: await groupResource(ctx, group, withMembers) };
    case "PUT": {
      const record = asRecord(body);
      const displayName = optionalString(record?.displayName, "displayName")?.trim();
      if (!displayName) throw new ScimError(400, "displayName is required", "invalidValue");
      const externalId = optionalString(record?.externalId, "externalId");
      await saveGroup(
        ctx,
        group,
        {
          displayName,
          ...(externalId ? { externalId } : {}),
          members: memberValues(record?.members),
        },
        actorId,
      );
      break;
    }
    case "PATCH": {
      const current = await ctx.db
        .query("scimGroupMembers")
        .withIndex("by_group", (q) => q.eq("groupId", group._id))
        .collect();
      let members = current.map((row) => row.userId);
      let displayName = group.displayName;
      let externalId = group.externalId;
      for (const { op, path, value } of patchOperations(body)) {
        const target = path?.trim().toLowerCase();
        if (!path) {
          const values = asRecord(value);
          if (!values) throw new ScimError(400, "A PATCH without path needs an object value");
          if (values.displayName !== undefined) {
            displayName = optionalString(values.displayName, "displayName") ?? displayName;
          }
          if (values.externalId !== undefined) {
            externalId = optionalString(values.externalId, "externalId");
          }
          if (values.members !== undefined) {
            const listed = memberValues(values.members);
            members = op === "add" ? [...members, ...listed] : listed;
          }
        } else if (target === "displayname") {
          if (op === "remove") throw new ScimError(400, "displayName is required", "mutability");
          displayName = optionalString(value, "displayName") ?? displayName;
        } else if (target === "externalid") {
          externalId = op === "remove" ? undefined : optionalString(value, "externalId");
        } else if (target === "members") {
          const listed = memberValues(value);
          if (op === "add") members = [...members, ...listed];
          else if (op === "replace") members = listed;
          else if (value === undefined) members = [];
          else members = members.filter((userId) => !listed.includes(userId));
        } else {
          const member = memberFromPath(path);
          if (!member || op !== "remove") {
            throw new ScimError(400, `Zelto can't change "${path}"`, "invalidPath");
          }
          members = members.filter((userId) => userId !== member);
        }
      }
      await saveGroup(
        ctx,
        group,
        { displayName, ...(externalId ? { externalId } : {}), members },
        actorId,
      );
      break;
    }
    case "DELETE": {
      const rows = await ctx.db
        .query("scimGroupMembers")
        .withIndex("by_group", (q) => q.eq("groupId", group._id))
        .collect();
      for (const row of rows) await ctx.db.delete(row._id);
      await ctx.db.delete(group._id);
      for (const row of rows) await syncGroupAccess(ctx, row.userId, actorId);
      await instanceAudit(ctx, {
        actorId,
        action: "group.delete",
        targetType: "group",
        targetId: group._id,
        details: { displayName: group.displayName },
      });
      return { status: 204, body: null };
    }
    default:
      throw new ScimError(405, `${method} /Groups/{id} isn't supported`);
  }
  const saved = await ctx.db.get(group._id);
  if (!saved) throw new ScimError(404, `Group ${id} not found`);
  return { status: 200, body: await groupResource(ctx, saved, true) };
}

/**
 * Runs one SCIM request for lib/scimHttp.ts, in one transaction: a request that fails part way
 * changes nothing. Bodies travel as JSON text (SCIM's `$ref` keys aren't Convex field names).
 * A SCIM error is thrown as `ConvexError({ status, body })` so the transaction rolls back.
 */
export const handle = internalMutation({
  args: {
    token: v.string(),
    method: v.string(),
    path: v.array(v.string()),
    query: v.string(),
    body: v.optional(v.string()),
  },
  returns: v.object({ status: v.number(), body: v.string() }),
  handler: async (ctx, args) => {
    try {
      const token = await findScimToken(ctx, args.token);
      if (!token) throw new ScimError(401, "Unknown or revoked SCIM token");
      if ((token.lastUsedAt ?? 0) < Date.now() - 60_000) {
        await ctx.db.patch(token._id, { lastUsedAt: Date.now() });
      }
      let body: unknown;
      try {
        body = args.body === undefined || args.body === "" ? undefined : JSON.parse(args.body);
      } catch {
        throw new ScimError(400, "The body isn't JSON", "invalidSyntax");
      }
      const [resource, id, ...rest] = args.path;
      if (rest.length > 0) throw new ScimError(404, "Not a SCIM endpoint");
      const params = new URLSearchParams(args.query);
      const request = { method: args.method, ...(id ? { id } : {}), params, body };
      const actorId = `${SCIM_ACTOR}${token._id}`;
      const baseUrl = scimBaseUrl();
      let response: ScimResponse;
      if (args.method === "GET" && resource === "ServiceProviderConfig" && !id) {
        response = { status: 200, body: serviceProviderConfig(baseUrl) };
      } else if (args.method === "GET" && resource === "ResourceTypes") {
        const types = resourceTypes(baseUrl);
        const one = types.find((type) => type.id === id);
        if (id && !one) throw new ScimError(404, `No resource type ${id}`);
        response = { status: 200, body: one ?? listResponse(types, types.length, 1) };
      } else if (args.method === "GET" && resource === "Schemas") {
        const all = schemas(baseUrl);
        const one = all.find((schema) => schema.id === id);
        if (id && !one) throw new ScimError(404, `No schema ${id}`);
        response = { status: 200, body: one ?? listResponse(all, all.length, 1) };
      } else if (resource === "Users") {
        response = await handleUsers(ctx, request, actorId);
      } else if (resource === "Groups") {
        response = await handleGroups(ctx, request, actorId);
      } else {
        throw new ScimError(404, "Not a SCIM endpoint");
      }
      return { status: response.status, body: JSON.stringify(response.body) };
    } catch (error) {
      if (error instanceof ScimError) {
        throw new ConvexError({ status: error.status, body: JSON.stringify(error.body) });
      }
      throw error;
    }
  },
});
