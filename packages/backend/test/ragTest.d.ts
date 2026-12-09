// Types of `@convex-dev/rag/test`, which ships as TypeScript source that doesn't pass this
// repo's strict checks (noUncheckedIndexedAccess); convex/tsconfig.json maps the import here.
import type { GenericSchema, SchemaDefinition } from "convex/server";
import type { TestConvex } from "convex-test";

export declare function register(
  t: TestConvex<SchemaDefinition<GenericSchema, boolean>>,
  name?: string,
): unknown;
