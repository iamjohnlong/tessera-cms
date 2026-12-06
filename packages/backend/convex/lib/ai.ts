import { createAnthropic } from "@ai-sdk/anthropic";
import { APICallError, type LanguageModelV4 } from "@ai-sdk/provider";
import { fail } from "./errors";

/**
 * The language models AI features use: the deployment owner's Anthropic key
 * (`ANTHROPIC_API_KEY`), with the model chosen by `TESSERA_AI_MODEL` (the Copilot) and
 * `TESSERA_AI_FAST_MODEL` (AI Assist).
 */
const DEFAULTS = { copilot: "claude-sonnet-5-5", assist: "claude-haiku-5-5" } as const;

export function aiModel(kind: keyof typeof DEFAULTS): LanguageModelV4 {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    fail(
      "CONFLICT",
      "AI isn't set up: set ANTHROPIC_API_KEY on the Convex deployment (npx convex env set ANTHROPIC_API_KEY …)",
    );
  }
  const name =
    (kind === "copilot" ? process.env.TESSERA_AI_MODEL : process.env.TESSERA_AI_FAST_MODEL) ??
    DEFAULTS[kind];
  return createAnthropic({ apiKey })(name);
}

/**
 * Runs a model call and turns the provider's refusals (no credit, bad key, overload) into an
 * error people can read, instead of a server error with a stack trace.
 */
export async function withModel<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (APICallError.isInstance(error)) {
      fail("CONFLICT", `The AI provider refused the request: ${error.message}`);
    }
    throw error;
  }
}
