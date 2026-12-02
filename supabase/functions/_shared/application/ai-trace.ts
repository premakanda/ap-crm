export interface AITrace {
  traceId: string;
  stage: string;
  durationMs: number;
  error?: string;
  httpStatus?: number | null;
  model?: string | null;
  mode?: string;
  messageCount?: number;
  finishReason?: string | null;
}
export type AIObserver = (event?: AITrace) => void;
