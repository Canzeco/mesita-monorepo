// Supabase Edge Function — business-me-get
//
// Authenticated. Mesita Business's Account page and menu read the signed-in
// person's own name and photo (MESITA-7562): the very read the guest app's
// consumer-profile-get makes (`readProfile`), behind a business door, since
// the EF name is the ACL. Answer: { ok: true, consumer: { …row }, flags }.
//
// Self-contained: the consumer door verifies the JWT; the shared read does the rest.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { readProfile } from "../_shared/consumers/profile-read.ts";

serveJson("business-me-get", async (req) => {
  const ctx = await requireConsumerRequest(req, { methods: ["GET", "POST"], suspendedOk: true });
  if (ctx instanceof Response) return ctx;
  return await readProfile(ctx);
});
