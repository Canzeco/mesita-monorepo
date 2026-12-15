// Supabase Edge Function — consumer-profile-get
//
// Authenticated. Returns the caller's consumer profile, creating it on first
// call (with sequential 8-digit `code` 0000-0000 for validators / support)
// and returning the consumer profile. `locale` is the language the guest
// chose (en | es-MX | pt-BR); null = never chose, the app follows the device
// (MESITA-5707). Beside the row, `flags` holds the feature flags the guest
// app reads: `guest_language` (MESITA-5734) and `realtime` (MESITA-5731).
// GET or POST, no body read; a suspended guest is answered too. Answer:
// { ok: true, consumer: { …row, social_level, social_lock,
// emulator_available, instagram_photo_state, phone_verified }, flags:
// { guest_language, realtime } }; a failed read or code assignment is a 500
// with a requestId.
//
// Self-contained: verifies the JWT, does its own DB read/upsert through the
// service role, never calls another Edge Function.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { readProfile } from "../_shared/consumers/profile-read.ts";

serveJson("consumer-profile-get", async (req) => {
  const ctx = await requireConsumerRequest(req, { methods: ["GET", "POST"], suspendedOk: true });
  if (ctx instanceof Response) return ctx;
  return await readProfile(ctx);
});
