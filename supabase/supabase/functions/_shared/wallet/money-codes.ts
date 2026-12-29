// Money codes (MESITA-3302). ONE source, TWO copies: this file and
// packages/place-profile/src/money-codes.ts are byte-identical; `deno task
// sync-shared` copies, money-twins.test.ts and `sync-shared:check` refuse
// drift. It imports nothing, so it compiles under Deno and under the
// package's TypeScript alike.
//
// Every code a money Edge Function answers with, so the client's copy never
// names one the server stopped sending. Each money EF's header comment
// lists the codes it sends; this list is their one anchor.

export const MONEY_CODES = [
  // The place or the account
  "no_account",
  // The place's Merchant account ended (MESITA-7124): its credit is locked
  "commerce_account_terminated",
  "currency_mismatch",
  "paused",
  "not_available",
  // the Mesita Payments switch is off here (MESITA-3396): no card part
  "cards_off",
  "place_code_required",
  // The place's outstanding credit across guests would pass its Credits
  // Limit after this buy (MESITA-3947; the MESITA-3305 test-mode cap before)
  "place_cap",
  // The guest would hold more than 10 Big vouchers of credit at this place,
  // by buying or by taking a gift (MESITA-7247; with held_cents, limit_cents)
  "guest_cap",
  // Special vouchers (MESITA-7718). special_off: they are not sold right now
  // (the flag or the share switch is off). special_alone: a Special voucher
  // is bought one at a time, with nothing else in the basket. special_sold_out:
  // no advance has room for the whole voucher (with voucher, left_count).
  // special_unavailable: the place cannot sell Special now (no Special
  // capacity, a missing signature, the account closing)
  "special_off",
  "special_alone",
  "special_sold_out",
  "special_unavailable",
  // The amount
  "below_minimum",
  "amount_required",
  "insufficient",
  "above_cap",
  // The waiter's charge (MESITA-3306): a ticket over 32 characters
  "ticket_too_long",
  // Payments Flow v2 (MESITA-3545): a tip that is not 0 to the cap; an
  // outside bill without the waiter's charge; credit already covers the bill
  // (nothing to pay outside); Received on a bill that is not paying outside
  "tip_invalid",
  "outside_needs_charge",
  "credit_covers",
  "not_outside",
  // The waiter's Received came after the guest cancelled paying the waiter,
  // or after that bill's 30 minutes
  "closed",
  "expired",
  // A guest's outside bills at one place in a rolling day passed the limit
  "outside_limit",
  // The session
  "sign_in",
  "forbidden",
  // service.mesita.ai's payments list without staff access (MESITA-3462)
  "staff_only",
  "in_progress",
  "locked",
  "taken",
  "gone",
  // Sending credit at a place that is no longer there (MESITA-6198): its own
  // refusal, not the link's "gone"
  "place_gone",
  // Stripe
  "checkout_failed",
  "bad_signature",
  "not_configured",
  // The Connect receiver (MESITA-3305): a signature older than its tolerance,
  // a body over the cap, an RPC that failed so Stripe retries
  "stale_event",
  "body_too_large",
  "settle_failed",
  // A stale Business › Payments tab sent a switch that no longer exists (MESITA-3408)
  "unknown_switch",
  // Why a voucher is not sellable yet
  "not_yet",
  "needs_card_payments",
  "needs_instagram",
  // Sending credit to a friend (MESITA-3292): live sending waits on the
  // lawyer (money_config.sending_live), ten open links per place, a link is
  // never the sender's own, and a link taken or taken back gives nothing
  "not_live",
  "too_many_open",
  "own_gift",
  "claimed",
  "taken_back",
  // A guest typed too many wrong gift codes this hour (MESITA-3737)
  "too_many_tries",
  // A voucher no longer sold: Story (MESITA-4641)
  "voucher_retired",
  // A voucher buy without a saved card (MESITA-4065: no Stripe page; the
  // guest adds a card in the app first)
  "card_required",
  // MESITA-5134, one package. A basket line whose expected_cents
  // is not today's price (the answer carries the current lines); Accept
  // Stripe Payments off while Offers is on; Admin's package save breaks a
  // ceiling or the ladder (the error names the rule); an unexpected failure
  // (with a request_id; the real error is only in the log)
  "price_changed",
  "offers_on",
  "invalid_package",
  "internal",
  // business-payment-set's answers (MESITA-3589), listed since MESITA-5134
  "needs_contract",
  "needs_stripe",
  "needs_loyalty_cards",
  "needs_place_code",
  // MESITA-5145: Cashback is off in the MVP (the loyalty_cards guard's
  // `cashback_off:`; the old business door during the deploy window)
  "cashback_off",
  // MESITA-5760 (Genesis M3, point 24): the guest's voucher purchases today
  // reached app_limits voucher_buys_per_guest_day (429, with retry_at)
  "daily_limit",
  // Quick Checkout (MESITA-8110), a voucher bought with no account. Starting:
  // too many unfinished purchases at the place, or from this address (429);
  // the address limit (429, with retry_at); no address seen; the request_id
  // belongs to another purchase, or was already paid (with session_id); no
  // email sender; Stripe did not answer
  "quick_busy",
  "address_busy",
  "slow_down",
  "address_unknown",
  "request_used",
  "already_paid",
  "email_not_ready",
  "stripe_unavailable",
  "bad_body",
  // Its link: the payment was not made, was paid back or is disputed; the
  // place's account ended and paid out; the address is not an email, or was
  // changed three times
  "not_paid",
  "refunded",
  "disputed",
  "place_closed",
  "not_ready",
  "email",
  "too_many_changes",
] as const;

export type MoneyCode = (typeof MONEY_CODES)[number];

export function isMoneyCode(v: unknown): v is MoneyCode {
  return typeof v === "string" && (MONEY_CODES as readonly string[]).includes(v);
}
