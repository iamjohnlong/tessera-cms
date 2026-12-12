import { type Remote } from "./http.js";
/**
 * Runs an operation on the GraphQL Management API (`/management/graphql`) and returns its
 * `data`. Any error in the answer, a refused request included, throws an ApiError with the
 * first error's code (the same codes as the REST API: FORBIDDEN, STALE_CHANGESET, …).
 */
export declare function managementGraphql<T>(remote: Remote, query: string, variables?: Record<string, unknown>): Promise<T>;
/** The GraphQL Management API's SDL; the same for every project. */
export declare const fetchManagementSdl: (remote: Remote) => Promise<string>;
