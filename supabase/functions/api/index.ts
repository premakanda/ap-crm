import { publicApiHandler } from "../_shared/infrastructure/public-api-runtime.ts";
Deno.serve(publicApiHandler());
