// Supabase Edge Function — consumer-gift-send
//
// MESITA-3292: the signed-in guest sends some of their credit at one place
// to a friend, as a one-time link. The credit leaves their balance at once
// (wallet_send_credit, under the pair lock, spendable only, ten open links
// per place); the friend takes it at the same place with
// consumer-gift-claim; the sender can take it back with
// consumer-gift-take-back while it is open. In live mode it refuses
// unless app_config.money_config.sending_live is true (on since
// MESITA-7280); in test mode it is always on.
//
// Body: { place_id: uuid, amount_cents: integer > 0, request_id: uuid }
// Response: { ok: true, outcome: "sent" | "already_sent", gift_id,
//             amount_cents, currency, token: string | null, test_mode }
//   token is the link's key; a replay (already_sent) answers null. Its hash
//   is what a claim checks; the key is also stored sealed
//   (_shared/wallet/gift-seal.ts) so consumer-gift-link-get can show it to the
//   sender again while the gift is open. The client builds the link:
//   <its host>/g/<token> (a 6-character key; a key any gift ever had is
//   refused, code_taken, and drawn again here).
//   400 amount_required | above_cap · 401 sign_in · 404 gone ·
//   409 not_live | insufficient (spendable_cents) | too_many_open (max_open) | taken ·
//   500 with request_id

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { capabilityRefusal } from "../_shared/core/capabilities.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { readSendBody } from "../_shared/wallet/gift.ts";
import { sendCredit } from "../_shared/wallet/gift-send.ts";

serveJson("consumer-gift-send", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to send credit" });
  if (ctx instanceof Response) return ctx;
  // MESITA-7700: off, this door refuses before anything is read or charged.
  const off = await capabilityRefusal(ctx.admin, "payments");
  if (off) return off;
  const { admin, user, env } = ctx;
  const userId = user.id;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const parsed = readSendBody(bodyRes.body);
  if (!parsed.ok) return json({ ok: false, code: parsed.code, error: parsed.error }, parsed.status);
  const input = parsed.input;

  return await sendCredit(admin, env, userId, input);
});
