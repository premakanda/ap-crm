import { sendMessageHandler } from "../_shared/adapters/messaging-http.ts";
import { messagingRuntime } from "../_shared/infrastructure/messaging-runtime.ts";
import { browserCors } from "../_shared/adapters/browser-cors.ts";
import { corsOrigins } from "../_shared/infrastructure/security-runtime.ts";
const runtime = messagingRuntime("send-message");
Deno.serve(
  browserCors(
    runtime.security.protect(sendMessageHandler({
      ...runtime,
      send: (actor, input) => runtime.messaging.send(actor, input),
    })),
    corsOrigins(),
  ),
);
