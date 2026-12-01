import { BackendError } from "../domain/errors.ts";

export function leadDescription(value: unknown): string {
  if (typeof value !== "string" || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(value)) {
    throw new BackendError("VALIDATION", "Invalid description");
  }
  const text = value.replace(/\s+/gu, " ").trim();
  if (!text || text.length > 2000) throw new BackendError("VALIDATION", "Invalid description");
  return text;
}

export function consultationDescription(
  messages: { direction: string; content: string }[],
): string {
  const text = messages.filter((row) => row.direction === "INBOUND")
    .map((row) => row.content).join(" ").replace(/\s+/gu, " ").trim();
  // Preserve the most recent clarifications; never split a UTF-16 surrogate pair.
  let tail = text.slice(-2000);
  if (/^[\uDC00-\uDFFF]/u.test(tail)) tail = tail.slice(1);
  return leadDescription(tail);
}
