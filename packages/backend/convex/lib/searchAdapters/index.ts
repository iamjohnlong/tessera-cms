import type { SearchProvider } from "../externalSearchSchema";
import { algolia } from "./algolia";
import { meilisearch } from "./meilisearch";
import type { EngineConnection, SearchEngine } from "./types";
import { typesense } from "./typesense";

export * from "./types";

/** The engine client of a provider. */
export function searchEngine(provider: SearchProvider, connection: EngineConnection): SearchEngine {
  switch (provider) {
    case "meilisearch":
      return meilisearch(connection);
    case "typesense":
      return typesense(connection);
    case "algolia":
      return algolia(connection);
  }
}
