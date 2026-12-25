// Supabase Edge Function — public-reward-pass-serve
//
// MESITA-7706: Apple Wallet's web service for the Rewards card. Wallet calls
// it, with no Supabase session: a pass carries this function's address and
// Apple appends its own paths, so its five doors live here.
//
//   POST   …/v1/devices/<device>/registrations/<pass type>/<serial>  { pushToken }
//          201 registered · 200 already · 401
//   DELETE …/v1/devices/<device>/registrations/<pass type>/<serial>
//          200 · 401. Removes that phone's registration for that card only.
//   GET    …/v1/devices/<device>/registrations/<pass type>?passesUpdatedSince=<tag>
//          200 { serialNumbers, lastUpdated } · 204 nothing changed
//   GET    …/v1/passes/<pass type>/<serial>
//          200 the pass · 304 not changed · 401
//   POST   …/v1/log  { logs: [] }   200 · 413 over 16 KB. Only counted.
//
// Register, unregister and the pass need "Authorization: ApplePass <token>",
// the token inside that card's pass, checked for that serial in constant
// time (_shared/rewards/pass-apple-service.ts).
//   503 not_configured while Apple's secrets are not set (the body holds that
//   code and nothing else) · 503 not_ready (REWARD_CARD_SECRET)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { passServiceDeps, servePassService } from "../_shared/rewards/pass-apple-service.ts";

serveJson("public-reward-pass-serve", async (req) => {
  const ctx = openRequest(req, ["GET", "POST", "DELETE"]);
  if (ctx instanceof Response) return ctx;
  return await servePassService(passServiceDeps({ fnName: "public-reward-pass-serve", env: ctx.env, admin: ctx.admin }), req);
});
