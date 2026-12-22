// Supabase Edge Function — consumer-wallet-get
//
// MESITA-3097 / MESITA-3302 / MESITA-3303: the signed-in guest's Wallet —
// one balance per place they hold credit at, Available and Pending, with
// its history. Every open purchase of theirs is settled with Stripe first,
// on the purchase's own connected account (paid → credited, expired →
// closed), so money paid by a guest who never came back from Checkout shows
// the next time they look. Settling runs under one 3-second budget: past
// it the read answers anyway, names the purchases still open (`settling`),
// and the next read, the receiver or the cron (W2b) finishes them. With
// `session_id` (Checkout's return) it also says what happened to that one
// purchase (`outcome`).
//
// ONE READ FOR THE WALLET (MESITA-3814, Pato: "first load the functions
// and then display all the wallets"): with `with_cards: true` the answer
// also carries the guest's saved cards (`cards`, read from Stripe in
// parallel with everything below; null when Stripe failed, so the money
// still answers). The /wallet page paints once, from this one answer. The
// Loyalty Card, Activity and Gift reads leave it off and never wait on Stripe.
//
// Body: { session_id?: string, with_cards?: boolean, special?: true }
//   MESITA-7718, `special`: a client that knows Special vouchers sends
//   `special: true`. Only then, and only while the flag `special_vouchers`
//   AND money_config.collect_special_share are on, a Special purchase's entry
//   carries its own key (voucher: special_small | special_big) with
//   voucher_kind: "special", and a Special purchase still Processing or
//   Failed is listed in `purchases`. For every other client the entry carries
//   the key of the Standard voucher of the same price (credit a guest holds
//   is never hidden, and the balance always counts it) and an uncredited
//   Special purchase is left out. A guest with no Special purchase gets the
//   same answer either way.
//   Example request:  { "with_cards": false, "special": true }
//   Example response: { "ok": true, "test_mode": true, "balances": [{ "place_id": "5b0b7d0e-…", "currency": "mxn",
//     "balance_cents": 26666, "entries": [{ "id": "…", "kind": "purchase", "amount_cents": 20000,
//       "voucher": "special_small", "voucher_kind": "special", "ticket_status": "paid_bonus_pending" }] }] }
// Response: { ok: true, test_mode,
//             balances: [{ place: { id, slug, name, photo, boost_tier, mesita_pay } | null, place_id, currency,
//               offers: { sell } (MESITA-4262, what Home's offer button says),
//                          balance_cents, available_cents, pending_cents,
//                          spendable_cents, last_at, pinned,
//                          entries: [{ id, kind, amount_cents, at, pending, available_at, payment_id, purchase_id, gift_id, refunded_cents?, ticket_status }] }],
//   ticket_status (MESITA-5545): the ticket catalog's status
//   (_shared/tickets/catalog.ts) of the purchase or gift behind an entry
//   (voucher: processing | paid_bonus_pending | completed | failed |
//   disputed | refunded; gift: sent | received | taken_back), null on a line
//   that belongs to neither. Every `gifts` and `sent_links` row carries its
//   gift's. The older fields beside it are unchanged.
//   paid_with (MESITA-6798): what paid the entry's purchase, { brand, last4,
//   wallet: apple_pay | google_pay | null } from Stripe's charge; null when
//   not recorded.
//   refunded_cents (MESITA-4915): card money returned on the entry's purchase.
//   available_at (MESITA-3549) rides a pending entry: when it turns
//   Available. Null on an Available entry.
//   spendable_cents (MESITA-3304) is Available minus credit held by open
//   payments, from wallet_balances: what the Pay tab can spend there now.
//   locked (MESITA-7124): { amount_cents, since, refund_ids } when this place's Commerce
//   account ended holding the guest's credit and Mesita has not paid it yet,
//   else null. It is in none of the balances and spends nowhere.
//   place.boost_tier is Premier's stored tier and place.mesita_pay the
//   green mark by moneyState's rule (MESITA-3514): the Wallet's marks and
//   its filter come from here, never from a catalog read.
//   pinned (MESITA-3582): the guest added this card by hand; a pinned card
//   with no entries is a $0 card they can remove.
//   MESITA-4708: no card_ok (MESITA-3305): a bill has no card part.
//             sent_links (MESITA-3292): [{ gift_id, place_id, amount_cents,
//               currency, created_at, can_share (MESITA-4390) }]: credit links the guest sent that
//               nobody took yet (already off their balance; take-back-able),
//             gifts (MESITA-4036): every gift the guest sent or received,
//               newest first, _shared/wallet/wallet-gifts.ts's GiftTicket + place:
//               status open|claimed|taken_back, role, sender and recipient
//               ({ name, photo, you }; recipient null until taken), entry,
//             refunds (MESITA-7131): the guest's Refund tickets, newest first,
//               [{ refund_id, place_id, place, amount_cents, currency,
//               ticket_status, ended_at, place_paid_at, available_on (only
//               while clearing), bounced, sent_at, paid_at }]; ticket_status is the
//               catalog's refund key, worked out now
//               (_shared/refunds/refund.ts),
//             can_send (MESITA-3292): sending credit is open in this
//               universe (always in test; live once money_config.sending_live),
//             checkout_copy (MESITA-5655): { no_refund: { en, es }, invoice:
//               { en, es } }, the two legal lines the voucher ticket prints,
//               from Admin › Translation (defaults where none is saved),
//             outcome?: "credited" | "already_paid" | "pending" | "expired" | "mismatch" | "none",
//             settling?: true, pending_purchases?: [purchase ids],
//             cards?: [{ id, brand, last4, exp_month, exp_year }] | null,
//             pay_method?: card|apple_pay|google_pay|null (with_cards only,
//               MESITA-4526: the default the Wallet header shows) }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { readWallet } from "../_shared/wallet/wallet-read.ts";

serveJson("consumer-wallet-get", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const userId = user.id;

  const body = await readJsonOr<Record<string, unknown>>(req, {});
  const sessionId = typeof body.session_id === "string" ? body.session_id : null;

  return await readWallet(admin, userId, { sessionId, withCards: body.with_cards === true, special: body.special === true });
});
