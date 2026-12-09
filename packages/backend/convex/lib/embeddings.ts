import { createOpenAI } from "@ai-sdk/openai";
import type { EmbeddingModelV4 } from "@ai-sdk/provider";
import { createVoyage } from "voyage-ai-provider";

/**
 * The embedding model semantic search uses (docs/SEMANTIC-SEARCH.md), chosen by the deployment's
 * env vars. Anthropic has no embeddings API, so it's a provider of its own:
 * - `TESSERA_EMBEDDINGS_PROVIDER`: `openai` or `voyage`; unset, semantic search is off;
 * - the provider's key: `OPENAI_API_KEY` or `VOYAGE_API_KEY`;
 * - optional `TESSERA_EMBEDDINGS_MODEL` (a model of that provider), `TESSERA_EMBEDDINGS_DIMENSIONS`
 *   (the vector size, 1024 by default) and, for `openai`, `TESSERA_EMBEDDINGS_BASE_URL` (any
 *   OpenAI-compatible endpoint, such as a self-hosted Ollama).
 *
 * Tests replace `embeddingConfig` with a fake model.
 */

/** The vector sizes the RAG component stores. */
export const EMBEDDING_DIMENSIONS = [128, 256, 512, 768, 1024, 1408, 1536, 2048, 3072, 4096];

const DEFAULT_DIMENSION = 1024;

const PROVIDERS = {
  openai: {
    label: "OpenAI",
    keyVar: "OPENAI_API_KEY",
    defaultModel: "text-embedding-3-small",
  },
  voyage: {
    label: "Voyage AI",
    keyVar: "VOYAGE_API_KEY",
    defaultModel: "voyage-3.5",
  },
} as const;

type ProviderName = keyof typeof PROVIDERS;

/** What a call embeds: stored content, or a search query (Voyage embeds them differently). */
export type EmbeddingPurpose = "document" | "query";

export interface EmbeddingConfig {
  /** `openai`, `voyage` (or `test` in tests). */
  provider: string;
  /** The provider's name for people. */
  providerLabel: string;
  modelId: string;
  dimension: number;
  model: EmbeddingModelV4;
  /** Provider options for an embed call of this purpose. */
  options: (purpose: EmbeddingPurpose) => Record<string, Record<string, string | number>>;
}

/** Why semantic search is off, for people setting it up. */
export interface EmbeddingsOff {
  reason: string;
}

const isProvider = (name: string): name is ProviderName => name in PROVIDERS;

/** The configured embedding model, or why there is none. */
export function embeddingConfig(): EmbeddingConfig | EmbeddingsOff {
  const name = process.env.TESSERA_EMBEDDINGS_PROVIDER?.trim().toLowerCase();
  if (!name) {
    return {
      reason:
        "No embedding provider is set up: set TESSERA_EMBEDDINGS_PROVIDER (openai or voyage) and the provider's API key on the Convex deployment",
    };
  }
  if (!isProvider(name)) {
    return {
      reason: `TESSERA_EMBEDDINGS_PROVIDER is "${name}"; use openai or voyage`,
    };
  }
  const provider = PROVIDERS[name];
  const apiKey = process.env[provider.keyVar];
  const baseURL = name === "openai" ? process.env.TESSERA_EMBEDDINGS_BASE_URL : undefined;
  // An OpenAI-compatible server of your own may not need a key.
  if (!apiKey && !baseURL) {
    return { reason: `Set ${provider.keyVar} on the Convex deployment to use ${provider.label}` };
  }
  const dimensionText = process.env.TESSERA_EMBEDDINGS_DIMENSIONS;
  const dimension = dimensionText ? Number(dimensionText) : DEFAULT_DIMENSION;
  if (!EMBEDDING_DIMENSIONS.includes(dimension)) {
    return {
      reason: `TESSERA_EMBEDDINGS_DIMENSIONS must be one of ${EMBEDDING_DIMENSIONS.join(", ")}`,
    };
  }
  const modelId = process.env.TESSERA_EMBEDDINGS_MODEL?.trim() || provider.defaultModel;
  if (name === "voyage") {
    return {
      provider: name,
      providerLabel: provider.label,
      modelId,
      dimension,
      model: createVoyage({ apiKey }).embeddingModel(modelId),
      options: (purpose) => ({ voyage: { inputType: purpose, outputDimension: dimension } }),
    };
  }
  // OpenAI's text-embedding-3 models shorten their vectors on request; other models (and
  // compatible servers) answer in their own size, which TESSERA_EMBEDDINGS_DIMENSIONS states.
  const shortens = !baseURL && modelId.startsWith("text-embedding-3");
  return {
    provider: name,
    providerLabel: baseURL ? "OpenAI-compatible" : provider.label,
    modelId,
    dimension,
    model: createOpenAI({ apiKey: apiKey ?? "unused", ...(baseURL ? { baseURL } : {}) }).embedding(
      modelId,
    ),
    options: (): Record<string, Record<string, number>> =>
      shortens ? { openai: { dimensions: dimension } } : {},
  };
}
