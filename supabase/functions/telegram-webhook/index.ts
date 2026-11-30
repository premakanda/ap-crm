import { telegramWebhookHandler } from "../_shared/adapters/messaging-http.ts";
import { messagingRuntime } from "../_shared/infrastructure/messaging-runtime.ts";
const runtime = messagingRuntime();
Deno.serve(
  telegramWebhookHandler({ ...runtime, receive: (input) => runtime.messaging.receive(input) }),
);
