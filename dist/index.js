// src/http.ts
var DEFAULT_RETRIES = 3;
var DEFAULT_MAX_WAIT_MS = 6e4;
function retryDelay(response, attempt) {
  const header = response.headers.get("Retry-After")?.trim();
  if (header) {
    if (/^\d+$/.test(header)) return Number(header) * 1e3;
    const date = Date.parse(header);
    if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  }
  return 1e3 * 2 ** attempt;
}
async function send(remote, path, init) {
  const fetchImpl = remote.fetch ?? fetch;
  const url = new URL(path, remote.url);
  const retries = remote.retry === false ? 0 : remote.retry?.retries ?? DEFAULT_RETRIES;
  const maxWaitMs = remote.retry === false ? 0 : remote.retry?.maxWaitMs ?? DEFAULT_MAX_WAIT_MS;
  for (let attempt = 0; ; attempt++) {
    const response = await fetchImpl(url, init);
    if (response.status !== 429 || attempt >= retries) return response;
    const wait = retryDelay(response, attempt);
    if (wait > maxWaitMs) return response;
    await response.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}
var ApiError = class extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.name = "ApiError";
  }
};
function errorOf(status, body, text) {
  const error = typeof body === "object" && body !== null && "error" in body ? body.error : void 0;
  if (typeof error === "object" && error !== null && "code" in error && "message" in error) {
    return new ApiError(
      status,
      String(error.code),
      String(error.message),
      "details" in error ? error.details : void 0
    );
  }
  return new ApiError(status, "HTTP_ERROR", `${status} ${text.slice(0, 200)}`);
}
async function call(remote, path, init = {}) {
  const response = await send(remote, path, {
    ...init,
    headers: {
      Authorization: `Bearer ${remote.token}`,
      "Content-Type": "application/json",
      ...init.headers
    }
  });
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = void 0;
  }
  if (!response.ok) throw errorOf(response.status, body, text);
  const value = body;
  return value;
}
var post = (remote, path, body) => call(remote, `/management/v1/${path}`, { method: "POST", body: JSON.stringify(body) });
async function fetchText(remote, path) {
  const response = await send(remote, path, {
    headers: { Authorization: `Bearer ${remote.token}` }
  });
  const text = await response.text();
  if (!response.ok) {
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = void 0;
    }
    throw errorOf(response.status, body, text);
  }
  return text;
}

// src/environments.ts
var listEnvironments = (remote) => call(remote, "/management/v1/environments");
var cloneEnvironment = (remote, clone) => post(
  remote,
  "environments/clone",
  clone
);
var cloneStatus = async (remote, id) => (await call(
  remote,
  `/management/v1/environments/clone?id=${encodeURIComponent(id)}`
)).clone;
var promoteAlias = (remote, alias, environment) => post(remote, "aliases/promote", { alias, environment });
var rollbackAlias = (remote, alias) => post(remote, "aliases/rollback", { alias });
var schemaDiff = (remote, from, to) => call(remote, `/management/v1/schema/diff?${new URLSearchParams({ from, to })}`);
var proposeSchemaDiff = (remote, diff) => post(
  remote,
  "schema/diff",
  diff
);

// src/graphql.ts
async function managementGraphql(remote, query, variables) {
  const response = await send(remote, "/management/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${remote.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, ...variables ? { variables } : {} })
  });
  const text = await response.text();
  let answer = {};
  try {
    answer = JSON.parse(text);
  } catch {
    throw new ApiError(response.status, "HTTP_ERROR", `${response.status} ${text.slice(0, 200)}`);
  }
  const [first] = answer.errors ?? [];
  if (first || answer.data == null) {
    throw new ApiError(
      response.status,
      first?.extensions?.code ?? "GRAPHQL_ERROR",
      first?.message ?? "The answer has no data",
      first?.extensions?.details
    );
  }
  return answer.data;
}
var fetchManagementSdl = (remote) => fetchText(remote, "/management/graphql/schema.graphql");

// src/releases.ts
var listReleases = async (remote) => (await call(remote, "/management/v1/releases")).releases;
var listSchedules = async (remote) => (await call(remote, "/management/v1/schedules")).schedules;
var runRelease = (remote, releaseId) => post(remote, "releases/run", { releaseId });

// src/schema.ts
var fetchSchema = (remote) => call(remote, "/management/v1/schema");
var applyPlan = (remote, plan) => call(remote, "/management/v1/schema/apply", {
  method: "POST",
  body: JSON.stringify(plan)
});
var fetchSdl = (remote) => fetchText(remote, "/graphql/schema.graphql");
var listChangesets = async (remote, status) => (await call(
  remote,
  `/management/v1/changesets${status ? `?status=${status}` : ""}`
)).changesets;
var proposeChangeset = (remote, changes) => post(remote, "changesets", changes);
var applyChangeset = (remote, id, confirmDestructive = false) => post(remote, "changesets/apply", {
  id,
  confirmDestructive
});
var discardChangeset = (remote, id) => post(remote, "changesets/discard", { id });

// src/settings.ts
var SETTINGS_SECTIONS = [
  "stages",
  "locales",
  "roles",
  "webhooks",
  "workflows",
  "previewUrls",
  "validators"
];
var fetchSettings = (remote) => call(remote, "/management/v1/settings");
var applySettings = (remote, plan) => call(
  remote,
  "/management/v1/settings/apply",
  { method: "POST", body: JSON.stringify(plan) }
);

// src/tokens.ts
var fetchViewer = (remote) => call(remote, "/management/v1/viewer");
var listTokens = async (remote) => (await call(remote, "/management/v1/tokens")).tokens;
var createToken = (remote, token) => post(remote, "tokens", token);
var revokeToken = (remote, id) => post(remote, "tokens/revoke", { id });
var setTokenIpAllowlist = (remote, id, ipAllowlist) => post(remote, "tokens/ip-allowlist", { id, ipAllowlist });

// src/client.ts
var ManagementClient = class {
  constructor(remote) {
    this.remote = remote;
  }
  /** The calling token, its project and environment. */
  viewer() {
    return fetchViewer(this.remote);
  }
  /** Runs a GraphQL Management API operation and returns its data. */
  graphql(query, variables) {
    return managementGraphql(this.remote, query, variables);
  }
  schema = {
    get: () => fetchSchema(this.remote),
    apply: (plan) => applyPlan(this.remote, plan),
    /** The Content API's SDL, as the token sees it. */
    contentSdl: () => fetchSdl(this.remote),
    /** The Management API's SDL. */
    managementSdl: () => fetchManagementSdl(this.remote),
    diff: (from, to) => schemaDiff(this.remote, from, to),
    proposeDiff: (diff) => proposeSchemaDiff(this.remote, diff)
  };
  changesets = {
    list: (status) => listChangesets(this.remote, status),
    propose: (changes) => proposeChangeset(this.remote, changes),
    apply: (id, confirmDestructive = false) => applyChangeset(this.remote, id, confirmDestructive),
    discard: (id) => discardChangeset(this.remote, id)
  };
  settings = {
    get: () => fetchSettings(this.remote),
    apply: (plan) => applySettings(this.remote, plan)
  };
  tokens = {
    list: () => listTokens(this.remote),
    create: (token) => createToken(this.remote, token),
    revoke: (id) => revokeToken(this.remote, id),
    setIpAllowlist: (id, ipAllowlist) => setTokenIpAllowlist(this.remote, id, ipAllowlist)
  };
  environments = {
    list: () => listEnvironments(this.remote),
    clone: (clone) => cloneEnvironment(this.remote, clone),
    cloneStatus: (id) => cloneStatus(this.remote, id),
    promote: (alias, environment) => promoteAlias(this.remote, alias, environment),
    rollback: (alias) => rollbackAlias(this.remote, alias)
  };
  releases = {
    list: () => listReleases(this.remote),
    schedules: () => listSchedules(this.remote),
    run: (releaseId) => runRelease(this.remote, releaseId)
  };
};
export {
  ApiError,
  ManagementClient,
  SETTINGS_SECTIONS,
  applyChangeset,
  applyPlan,
  applySettings,
  call,
  cloneEnvironment,
  cloneStatus,
  createToken,
  discardChangeset,
  fetchManagementSdl,
  fetchSchema,
  fetchSdl,
  fetchSettings,
  fetchViewer,
  listChangesets,
  listEnvironments,
  listReleases,
  listSchedules,
  listTokens,
  managementGraphql,
  promoteAlias,
  proposeChangeset,
  proposeSchemaDiff,
  revokeToken,
  rollbackAlias,
  runRelease,
  schemaDiff,
  setTokenIpAllowlist
};
