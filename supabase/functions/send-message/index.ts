import { sendMessageHandler } from "../_shared/adapters/messaging-http.ts";
import { messagingRuntime } from "../_shared/infrastructure/messaging-runtime.ts";
import { browserCors } from "../_shared/adapters/browser-cors.ts";
const runtime = messagingRuntime();
Deno.serve(
  browserCors(
    sendMessageHandler({
      ...runtime,
      send: (actor, input) => runtime.messaging.send(actor, input),
    }),
  ),
);
