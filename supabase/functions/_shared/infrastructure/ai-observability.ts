import type { AITrace } from "../application/ai-trace.ts";

// Only operational metadata. Never log a prompt, response text, token or customer ID.
export function safeAITrace(event: AITrace): void {
  const identifier = (value: unknown) =>
    typeof value === "string" &&
      /^[a-z0-9_:/.-]{1,140}$/iu.test(value) && !/sk-|eyJ|ghp_/iu.test(value)
      ? value
      : null;
  console.info(JSON.stringify({
    event: "ai_trace",
    traceId: identifier(event.traceId),
    stage: identifier(event.stage),
    durationMs: Math.round(event.durationMs),
    error: identifier(event.error),
    httpStatus: event.httpStatus ?? null,
    model: identifier(event.model),
    mode: identifier(event.mode),
    messageCount: event.messageCount ?? null,
    finishReason: identifier(event.finishReason),
  }));
}
