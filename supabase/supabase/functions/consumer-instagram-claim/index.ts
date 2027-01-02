// Supabase Edge Function — consumer-instagram-claim
//
// RETIRED (MESITA-8233, Pato, 2027-01-02: "REMOVE INSTAGRAM FOR GUESTS."). The
// phone builds testers still hold call it from sign-up's Instagram step and
// from Me › Instagram. It reads nothing and saves nothing: every action gets
// the same refusal, whose words those builds show; sign-up's Skip still
// finishes the account. No app in this repo calls it. Delete the folder once no
// such build is in use (docs/mobile-app/surviving-backend-changes.md).
//
// Body: ignored. Answer: 410 { ok: false, code: "instagram_removed", error }.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";

serveJson("consumer-instagram-claim", () =>
  Promise.resolve(json({
    ok: false,
    code: "instagram_removed",
    error: "Mesita no longer uses Instagram. Skip this step.",
  }, 410)));
