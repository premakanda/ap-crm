import { sendMessageHandler } from "../_shared/adapters/messaging-http.ts";
import { messagingRuntime } from "../_shared/infrastructure/messaging-runtime.ts";
const runtime = messagingRuntime();
Deno.serve(
  sendMessageHandler({ ...runtime, send: (actor, input) => runtime.messaging.send(actor, input) }),
);
