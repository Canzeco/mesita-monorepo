// Supabase Edge Function — consumer-bill-get
//
// MESITA-3562 (Pay at the table, _shared/bills/tab.ts): the guest's poll of their
// tab. One tab row, its payment rows, the guest's spendable credit here and
// the place's Cash Payments switch. Cheap on purpose: the Pay screen polls it
// about every 1.5 s while waiting for the bill, backing off, and stops when
// hidden or the ticket is final (ticket_status completed or cancelled).
//
// MESITA-4708: no card part for a bill. `rates` is cash_available only; the
// saved cards (`with_cards`), the card part's poll (`card_action`,
// `express_action`, `card_error`) and the card rates are gone. A Stripe
// object an older bill still holds is settled by the receiver and the cron.
//
// MESITA-5452: `tab_id` is the bill the guest accepted (pay_bills, one row
// from open to paid); it reads as a guest tab (billAsTab). The read moves the
// ticket on: a live ticket past its clock ends (expired; its hold let go).
// `remint: true` reissues the bill's QR (the old one works 60 s more).
// `server_now` lets the countdown run on the server's clock.
// Body: { tab_id: uuid, remint?: boolean }
// MESITA-3707: a guest tab's QR lives on the guest's phone; `remint: true`
// (sent only when the phone lost it) answers `token` and `qr_url` for the
// guest's own guest tab before its window ends, and the older QR stops
// working. A plain read never re-mints.
// Response: { ok: true, tab: { tab_id, place, ticket_status, cancel_reason,
//             state, currency, bill_cents,
//             tip_suggested_cents, bill_version, ticket,
//             spendable_cents, rates: { cash_available }, credit_cents,
//             cash_bill_cents, cash_tip_cents, cash_due_cents,
//             cash_received_cents, card_bill_cents, card_tip_cents (0 since
//             MESITA-4708), parts, paid_at, expires_at, updated_at,
//             test_mode }, server_now }
//   MESITA-6055: `tab.place` is { id, name, photo_url }: the place's round
//   photo, so the Visit ticket wears it on a link or a reload.
//   MESITA-5543: `tab.ticket_status` (in_progress | completed | cancelled) is
//   the bill's status in the ticket catalog and `tab.cancel_reason` why a
//   cancelled one ended (the catalog's VISIT_CANCEL_REASONS key; else null).
//   MESITA-5810: `tab.state` is the handshake's step (billState: open, sent,
//   accepted, confirming, declined, paid, cancelled, expired), a step and
//   not a status. No older tab word is sent.
//   `tab.table` and `tab.my_share_tab_id` are always null and `tab.origin`
//   always "guest" since split bills and waiter tabs went (MESITA-5456).
//   MESITA-4747: `back` is the Back this paid bill earned (Pato: "Visit
//   1. Pay 2. Wait 1 hour 3. Get Back"): the sum of its cashback lines, when
//   the last one lands, and whether it is still Pending; null when the bill
//   earned none (or is not paid). The Visit ticket draws its three steps.
//   MESITA-4878: `prepay_tip` on a paid guest bill: the voucher here that would
//   have paid the part paid outside and what it would have saved; null when
//   none, or when that read fails (the receipt never waits on it).
//   400 (a malformed call) · 401 sign_in · 404 not_found (no such tab of
//   this guest)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { pollGuestTab } from "../_shared/bills/tab-poll.ts";

serveJson("consumer-bill-get", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to pay" });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const tabId = bodyRes.body.tab_id;
  if (!isUuid(tabId)) return json({ ok: false, error: "tab_id must be a tab id" }, 400);

  try {
    return await pollGuestTab(admin, user, { tabId, remint: bodyRes.body.remint === true });
  } catch (err) {
    return failWithRequestId("consumer-bill-get", "Couldn't read the tab. Try again.", err);
  }
});
