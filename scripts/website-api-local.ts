import { publicApiHandler } from "../supabase/functions/_shared/infrastructure/public-api-runtime.ts";

Deno.serve({ hostname: "127.0.0.1", port: 54325 }, publicApiHandler());
