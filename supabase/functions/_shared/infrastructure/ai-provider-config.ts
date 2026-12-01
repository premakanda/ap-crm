import { MockAIProvider } from "./mock-ai-provider.ts";
import type { AIProvider } from "../application/ai-assistant.ts";

// Reserved server-only AI_API_BASE_URL, AI_MODEL, AI_API_KEY are documented for a future adapter.
// Merely adding a key must never enable outbound traffic or charges.
export function configuredAIProvider(get = (name: string) => Deno.env.get(name)): AIProvider {
  if ((get("AI_PROVIDER") || "mock") !== "mock") {
    throw new Error(
      "External AI is disabled pending approval, privacy review and adapter implementation",
    );
  }
  return new MockAIProvider();
}
