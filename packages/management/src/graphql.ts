import { ApiError, fetchText, type Remote, send } from "./http";

interface GraphqlAnswer<T> {
  data?: T | null;
  errors?: { message: string; extensions?: { code?: string; details?: unknown } }[];
}

/**
 * Runs an operation on the GraphQL Management API (`/management/graphql`) and returns its
 * `data`. Any error in the answer, a refused request included, throws an ApiError with the
 * first error's code (the same codes as the REST API: FORBIDDEN, STALE_CHANGESET, …).
 */
export async function managementGraphql<T>(
  remote: Remote,
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const response = await send(remote, "/management/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${remote.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, ...(variables ? { variables } : {}) }),
  });
  const text = await response.text();
  let answer: GraphqlAnswer<T> = {};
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
      first?.extensions?.details,
    );
  }
  return answer.data;
}

/** The GraphQL Management API's SDL; the same for every project. */
export const fetchManagementSdl = (remote: Remote) =>
  fetchText(remote, "/management/graphql/schema.graphql");
