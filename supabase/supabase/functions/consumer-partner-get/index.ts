// Supabase Edge Function — consumer-partner-get
//
// MESITA-5722, MESITA-7132: Me › Referrals reads whether the signed-in guest
// is in Referrals, their code, whether bank payouts are open, whether Stripe
// can pay their bank account, and their money by state, one entry per
// currency, and what a code earns at today's prices. Only the caller's own rows are read, and nothing calls Stripe
// (consumer-payout-account-get reads the bank account again). The rules are
// _shared/partners/reads.ts. Behind genesis_partners: off, 404 not_available.
//
// Body: {}
// Response: 200 { ok: true, test_mode, partner: boolean, deactivated: boolean,
//                 partner_code: { code, status, created_at, expires_at, ended_at } | null,
//                 payouts_open: boolean, bank_added: boolean, bank_ready: boolean,
//                 totals: [{ currency, clearing_cents, on_hold_cents, needs_bank_cents, ready_cents,
//                            problem_cents, on_its_way_cents, paid_cents, owed_back_cents,
//                            next_payout_cents, below_minimum }],
//                 earns: [{ bought: "place_create" | "pro", pays_cents, earns_cents, currency }] }
//         | 404 not_available | 500 | 401 signed out

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { answerPartnerGet, partnerReadDeps } from "../_shared/partners/reads.ts";

serveJson("consumer-partner-get", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  return await answerPartnerGet(partnerReadDeps(ctx.admin), ctx.user);
});
