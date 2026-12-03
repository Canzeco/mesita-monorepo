// Supabase Edge Function — consumer-web-get-profile
//
// Authenticated. Returns the caller's consumer profile, creating it on first
// call (with sequential 8-digit `code` 0000-0000 for validators / support)
// and returning the consumer profile.
//
// Self-contained: verifies the JWT, does its own DB read/upsert through the
// service role, never calls another Edge Function.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { readProfile } from "../_shared/consumers/profile-read.ts";

serveJson("consumer-web-get-profile", async (req) => {
  const ctx = await requireConsumerRequest(req, { methods: ["GET", "POST"], suspendedOk: true });
  if (ctx instanceof Response) return ctx;
  return await readProfile(ctx);
});
