import { MockAIProvider } from "./mock-ai-provider.ts";
import type { AIProvider } from "../application/ai-assistant.ts";
import { OpenRouterAIProvider } from "./openrouter-ai-provider.ts";
import { GroqAIProvider } from "./groq-ai-provider.ts";

export function configuredAIProvider(get = (name: string) => Deno.env.get(name)): AIProvider {
  const provider = get("AI_PROVIDER") || "mock";
  if (get("APP_ENV") === "production" && provider !== "mock") {
    throw new Error("External AI providers are not approved for production");
  }
  if (provider === "groq") {
    return new GroqAIProvider(get("GROQ_API_KEY") || "", get("AI_MODEL") || "qwen/qwen3.8-27b");
  }
  if (provider === "openrouter") {
    return new OpenRouterAIProvider(
      get("OPENROUTER_API_KEY") || "",
      get("AI_MODEL") || "google/gemma-4-26b-a4b-it:free",
    );
  }
  if (provider !== "mock") throw new Error("AI provider configuration is invalid");
  return new MockAIProvider();
}
