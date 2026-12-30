// Supabase Edge Function — consumer-go-doors-get
//
// MESITA-8182: which doors of Mesita Go (go.mesita.ai) are open. Each door is
// a flag of its own (_shared/core/flags.ts). Nobody signs in for it: Go is for
// someone who opens a link. It names no place and no guest, and it only tells;
// the function that starts a purchase or a request reads its flag again.
//
// Body: {}
// Response: { ok: true, doors: { premier, vouchers, gifts, add, reservations: boolean } }
//   A failed read of the flags answers every door false.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { readFlags } from "../_shared/core/flags.ts";

serveJson("consumer-go-doors-get", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const flags = await readFlags(ctx.admin);
  return json({
    ok: true,
    doors: {
      premier: flags.go_premier,
      vouchers: flags.go_vouchers,
      gifts: flags.go_gifts,
      add: flags.go_add,
      reservations: flags.go_reservations,
    },
  });
});
