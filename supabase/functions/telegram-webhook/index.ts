import { telegramWebhookHandler } from "../_shared/adapters/messaging-http.ts";
import { messagingRuntime } from "../_shared/infrastructure/messaging-runtime.ts";
const runtime = messagingRuntime("telegram-webhook");
Deno.serve(
  runtime.security.protect(telegramWebhookHandler({
    ...runtime,
    afterAuthentication: runtime.security.webhook,
    receive: async (input) => {
      await runtime.security.sender(Deno.env.get("TELEGRAM_INTEGRATION_KEY")!, input.userId);
      return runtime.messaging.receive(input);
    },
  })),
);
