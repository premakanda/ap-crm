import { OpenRouterAIProvider } from "./openrouter-ai-provider.ts";

// Same privacy, prompt, JSON handling, timeout and no-retry policy; Groq wire settings only.
export class GroqAIProvider extends OpenRouterAIProvider {
  constructor(key: string, model = "qwen/qwen3.8-27b", transport: typeof fetch = fetch) {
    super(key, model, transport, "groq");
  }
}
