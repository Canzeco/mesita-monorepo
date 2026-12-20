// Business › Payments (MESITA-3296): the money posture is one literal, and the
// state a page shows is a pure read of the row. Money and auth, so pinned.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { accountState, accountView, snapshotFromStripe } from "./payments.ts";
import { isPaymentKey, settingsFromRow } from "./payments-settings.ts";
import { contractViewOf, LOYALTY_CARDS_SIGNED_TEXTS, LOYALTY_CARDS_TERMS_TEXT, LOYALTY_CARDS_TERMS_VERSION, sha256Hex, signedTextOf } from "./payments-terms.ts";
import { chargesEnabledByPlace, stripeStateByPlace } from "./payments-stripe-state.ts";
import { type CreditRoomRow, creditRoomByPlace, listRowMoney, vouchersFitRoom } from "./payments-list-row.ts";
import { CONNECT_CONTROLLER, CONNECT_CONTROLLER_NO_DASHBOARD, connectApiVersion, isDashboardPairRefusal } from "./payments-connect.ts";

Deno.test("the place pays Stripe, Stripe bears losses and collects, whatever the dashboard", () => {
  for (const c of [CONNECT_CONTROLLER, CONNECT_CONTROLLER_NO_DASHBOARD]) {
    assertEquals(c.fees.payer, "account");
    assertEquals(c.losses.payments, "stripe");
    assertEquals(c.requirement_collection, "stripe");
  }
  assertEquals(CONNECT_CONTROLLER.stripe_dashboard.type, "express");
  assertEquals(CONNECT_CONTROLLER_NO_DASHBOARD.stripe_dashboard.type, "none");
});

Deno.test("the Connect API version is the preview unless a secret overrides it", () => {
  assertEquals(connectApiVersion(() => undefined), "2026-06-24.preview");
  assertEquals(connectApiVersion(() => "  "), "2026-06-24.preview");
  assertEquals(connectApiVersion(() => "2026-10-01.preview"), "2026-10-01.preview");
});

Deno.test("only the dashboard pair refusal is retried without a dashboard", () => {
  assertEquals(isDashboardPairRefusal("When stripe_dashboard[type]=express, your platform must collect fees and be liable"), true);
  assertEquals(isDashboardPairRefusal("Invalid API Key provided"), false);
});

Deno.test("the account's state is one of four words", () => {
  assertEquals(accountState(null), "none");
  assertEquals(accountState({ charges_enabled: false, details_submitted: false, disabled_reason: null }), "onboarding");
  assertEquals(accountState({ charges_enabled: false, details_submitted: true, disabled_reason: null }), "restricted");
  assertEquals(accountState({ charges_enabled: false, details_submitted: false, disabled_reason: "requirements.past_due" }), "restricted");
  assertEquals(accountState({ charges_enabled: true, details_submitted: true, disabled_reason: null }), "ready");
});

Deno.test("a test account once payments run live reads as none, never Connected (MESITA-6246)", () => {
  const view = accountView({
    place_id: "p",
    stripe_account_id: "acct_test",
    livemode: false,
    account_country: "MX",
    charges_enabled: true,
    details_submitted: true,
    payouts_enabled: true,
    requirements_due: [],
    disabled_reason: null,
  }, true);
  assertEquals([view.other_mode, view.state, view.stage, view.charges_enabled, view.country], [true, "none", "none", false, null]);
});

Deno.test("the page never gets the account id or Stripe's words", () => {
  const view = accountView({
    place_id: "p",
    stripe_account_id: "acct_1",
    livemode: false,
    account_country: "MX",
    charges_enabled: false,
    details_submitted: true,
    payouts_enabled: false,
    requirements_due: ["external_account", "individual.id_number"],
    disabled_reason: "requirements.past_due",
  }, false);
  assertEquals(view, {
    other_mode: false,
    state: "restricted",
    stage: "restricted",
    livemode: false,
    country: "MX",
    charges_enabled: false,
    payouts_enabled: false,
    details_submitted: true,
    requirements_due: 2,
  });
  assertEquals("stripe_account_id" in view, false);
});

Deno.test("Stripe's Account object becomes the row, missing fields read as off", () => {
  assertEquals(snapshotFromStripe({}, false), {
    livemode: false,
    account_country: null,
    charges_enabled: false,
    details_submitted: false,
    payouts_enabled: false,
    requirements_due: [],
    disabled_reason: null,
  });
  const s = snapshotFromStripe({ country: "MX", charges_enabled: true, requirements: { currently_due: ["a", 1], disabled_reason: null } }, false);
  assertEquals(s.charges_enabled, true);
  assertEquals(s.requirements_due, ["a"]);
});

Deno.test("settings: no row is everything Off, App Payments included; unknown keys refused", () => {
  const off = settingsFromRow(null);
  // Eleven switches and four rates (credit and prepay since MESITA-3827;
  // Accept Stripe Payments since MESITA-3946, On by default like its column).
  // Ten since the VIP offer left (MESITA-4249); nine since Welcome left
  // (MESITA-4636); ten again with VIP back (MESITA-4640); nine since Story
  // left (MESITA-4642); ten with Welcome back (MESITA-4645); eleven with
  // Check the guest (MESITA-5271), Off with no row; ten since VIP was
  // deleted (MESITA-5455); nine since Check the guest left: it is asked on
  // every checkout (MESITA-5727).
  // Eleven keys with Mesita's two switches above them (MESITA-5557): not set
  // with no row, set only by an outright true, and never an owner's key.
  // Twelve with Bids (MESITA-6542): Off with no row, On on a row unless the
  // row says false, like its column's default. Eleven since Welcome was
  // deleted (MESITA-7490).
  assertEquals(Object.keys(off).length, 11);
  assertEquals(off.bids, false);
  assertEquals(settingsFromRow({}).bids, true);
  assertEquals(settingsFromRow({ bids: false }).bids, false);
  assertEquals([off.admin_vouchers_off, off.admin_pay_off], [false, false]);
  assertEquals(settingsFromRow({ admin_vouchers_off: true }).admin_vouchers_off, true);
  assertEquals(settingsFromRow({ admin_pay_off: "yes" } as Record<string, unknown>).admin_pay_off, false);
  assertEquals(isPaymentKey("admin_vouchers_off") || isPaymentKey("admin_pay_off"), false);
  assertEquals(off.stripe_payments, true);
  assertEquals(settingsFromRow({ stripe_payments: false }).stripe_payments, false);
  // Mesita Prepayments (MESITA-3597) reads off with no row and from anything but true.
  assertEquals(off.prepayments, false);
  assertEquals(settingsFromRow({ prepayments: "yes" }).prepayments, false);
  assertEquals(isPaymentKey("prepayments"), true);
  assertEquals(Object.entries(off).filter(([k]) => k !== "stripe_payments").every(([, v]) => v === false), true);
  // Mesita Payments (MESITA-3599) is Off with no row and On only on an outright
  // true: it needs a Stripe account that takes cards, which no row can say.
  assertEquals(off.pay_cards, false);
  assertEquals(settingsFromRow({ pay_cards: true }).pay_cards, true);
  assertEquals(settingsFromRow({ pay_cards: "yes" }).pay_cards, false);
  assertEquals(settingsFromRow({ loyalty_cards: true, voucher_vip: true } as Record<string, unknown>).loyalty_cards, true);
  // MESITA-5455: a row still carrying voucher_vip reads past it.
  assertEquals("voucher_vip" in settingsFromRow({ voucher_vip: true } as Record<string, unknown>), false);
  // A row still carrying the dead columns (MESITA-3408, dropped by MESITA-3409) reads past them.
  const old = settingsFromRow({ pay_cash: false, pay_credits: false, voucher_200: true } as Record<string, unknown>);
  assertEquals("pay_cash" in old || "pay_credits" in old, false);
  assertEquals(old.voucher_200, true);
  assertEquals(isPaymentKey("voucher_200"), true);
  assertEquals(isPaymentKey("prepay_enabled"), false);
  // A stale Payments tab can still send these; set-payment answers unknown_switch.
  assertEquals(isPaymentKey("pay_cash"), false);
  assertEquals(isPaymentKey("pay_credits"), false);
  // MESITA-6514: Welcome's switch left the schema; set-payment refuses it, On or Off.
  assertEquals(isPaymentKey("voucher_welcome"), false);
});

Deno.test("list rows (MESITA-3408): the mark lights where a guest can pay by card or buy a voucher", () => {
  // No settings row, charging account: Mesita Payments is Off until the owner
  // turns it on (MESITA-3599), so no mark.
  assertEquals(listRowMoney(undefined, true), { sell: [], mesita_pay: false, vouchers_on_sale: false });
  // No charging account: nothing.
  assertEquals(listRowMoney({ ...settingsFromRow(null), loyalty_cards: true, voucher_200: true }, false), { sell: [], mesita_pay: false, vouchers_on_sale: false });
  // Pay by phone off, MX$200 on with Loyalty Cards, charging: sells and shows the mark.
  assertEquals(listRowMoney({ ...settingsFromRow(null), loyalty_cards: true, prepayments: true, pay_cards: false, voucher_200: true }, true), { sell: ["voucher_200"], mesita_pay: true, vouchers_on_sale: true });
  // Mesita Prepayments Off (MESITA-3597): the voucher's own switch alone sells nothing.
  assertEquals(listRowMoney({ ...settingsFromRow(null), loyalty_cards: true, pay_cards: false, voucher_200: true }, true).sell, []);
  // Pay by phone off, nothing on: no mark.
  assertEquals(listRowMoney({ ...settingsFromRow(null), pay_cards: false, loyalty_cards: true }, true), { sell: [], mesita_pay: false, vouchers_on_sale: false });
  // Accept Stripe Payments Off (MESITA-3946): no card pay, no voucher, no mark.
  assertEquals(
    listRowMoney({ ...settingsFromRow(null), stripe_payments: false, loyalty_cards: true, prepayments: true, pay_cards: true, voucher_200: true }, true),
    { sell: [], mesita_pay: false, vouchers_on_sale: false },
  );
});

// The "Stripe" general state and the guest Pay mark read one rule
// (MESITA-3394): charging, in the server's Stripe mode; a failed read is
// "unknown" (null), never "no". A chain fake stands in for PostgREST.
function accountsFake(result: { data: unknown[] | null; error: { message: string } | null }) {
  const calls = { in: 0 };
  const client = {
    from: () => ({ select: () => ({ in: () => { calls.in++; return Promise.resolve(result); } }) }),
  } as unknown as SupabaseClient;
  return { client, calls };
}

Deno.test("chargesEnabledByPlace: only charging accounts in the requested Stripe mode", async () => {
  const { client } = accountsFake({
    data: [
      { place_id: "a", charges_enabled: true, livemode: false },
      { place_id: "b", charges_enabled: true, livemode: true },
      { place_id: "c", charges_enabled: false, livemode: false },
    ],
    error: null,
  });
  assertEquals(await chargesEnabledByPlace(client, ["a", "b", "c", "d"], false), new Set(["a"]));
  assertEquals(await chargesEnabledByPlace(client, ["a", "b", "c", "d"], true), new Set(["b"]));
});

Deno.test("chargesEnabledByPlace: no ids reads nothing; a failed read is null, not empty", async () => {
  const empty = accountsFake({ data: [], error: null });
  assertEquals(await chargesEnabledByPlace(empty.client, [], false), new Set());
  assertEquals(empty.calls.in, 0);
  const failed = accountsFake({ data: null, error: { message: "boom" } });
  assertEquals(await chargesEnabledByPlace(failed.client, ["a"], false), null);
});

// The admin Stripe filter (MESITA-3395) reads three states off the same rows
// and the same in-mode rule, so "charging" there is the guest Pay mark here.
Deno.test("stripeStateByPlace: none · onboarding · charging in the requested mode", async () => {
  const { client } = accountsFake({
    data: [
      { place_id: "a", charges_enabled: true, livemode: false },
      { place_id: "b", charges_enabled: true, livemode: true },
      { place_id: "c", charges_enabled: false, livemode: false },
    ],
    error: null,
  });
  assertEquals(
    await stripeStateByPlace(client, ["a", "b", "c", "d"], false),
    new Map([["a", "charging"], ["b", "none"], ["c", "onboarding"], ["d", "none"]]),
  );
  const failed = accountsFake({ data: null, error: { message: "boom" } });
  assertEquals(await stripeStateByPlace(failed.client, ["a"], false), null);
});

// MESITA-5303: withVouchersUpTo's Prepay gate reads the same room the
// Offers page's vouchersOnSale does (_shared/wallet/vouchers.ts), from one batched
// read instead of the single-place pair (place_credit_limit,
// wallet_place_outstanding). voucher_200 in MXN: price MX$200, bonus 10% =
// MX$20, credit MX$220 (22,000 cents) at the catalog's fallback bonus.
Deno.test("vouchersFitRoom: the cheapest voucher's credit against outstanding and the limit", () => {
  const room = (outstandingCents: number, limitCents: number | null): CreditRoomRow => ({ currency: "mxn", outstandingCents, limitCents });
  // Landing exactly on the limit still fits (overCreditLimit's own rule).
  assertEquals(vouchersFitRoom(room(0, 22_000), ["voucher_200"]), true);
  assertEquals(vouchersFitRoom(room(1, 22_000), ["voucher_200"]), false);
  // No live credit line (limit 0, MESITA-5744; null for a place the read
  // did not find): never on sale, whatever is on it.
  assertEquals(vouchersFitRoom(room(0, null), ["voucher_200"]), false);
  assertEquals(vouchersFitRoom(room(0, 0), ["voucher_200"]), false);
  // No room read (absent): reads as room enough, same as a failed single-place read.
  assertEquals(vouchersFitRoom(undefined, ["voucher_200"]), true);
  // Nothing to sell costs nothing, but an outstanding past the limit still
  // fails closed, exactly as vouchersOnSale's own room branch does.
  assertEquals(vouchersFitRoom(room(999_999, 22_000), []), false);
  assertEquals(vouchersFitRoom(room(22_000, 22_000), []), true);
  assertEquals(vouchersFitRoom(room(0, 0), []), false);
});

Deno.test("creditRoomByPlace: no ids reads nothing; a failed call is null, never thrown", async () => {
  const empty = { rpc: () => Promise.resolve({ data: [], error: null }) } as unknown as SupabaseClient;
  assertEquals(await creditRoomByPlace(empty, [], false), new Map());
  const okClient = {
    rpc: () => Promise.resolve({
      data: [{ place_id: "a", currency: "mxn", outstanding_cents: 5_000, limit_cents: 100_000 }],
      error: null,
    }),
  } as unknown as SupabaseClient;
  assertEquals(
    await creditRoomByPlace(okClient, ["a"], false),
    new Map([["a", { currency: "mxn", outstandingCents: 5_000, limitCents: 100_000 }]]),
  );
  const erroredClient = { rpc: () => Promise.resolve({ data: null, error: { message: "boom" } }) } as unknown as SupabaseClient;
  assertEquals(await creditRoomByPlace(erroredClient, ["a"], false), null);
  const throwingClient = { rpc: () => { throw new Error("boom"); } } as unknown as SupabaseClient;
  assertEquals(await creditRoomByPlace(throwingClient, ["a"], false), null);
});

// MESITA-5604 (legal): "View agreement" shows the text that was signed, never
// a newer one. Each archived text hashes to its key, the current text is
// archived, and a signature whose hash or version is unknown reads no text.
Deno.test("the signed text is the one whose hash the signature stored, never another", async () => {
  for (const [sha, { version, text }] of Object.entries(LOYALTY_CARDS_SIGNED_TEXTS)) {
    assertEquals(await sha256Hex(text), sha, version);
  }
  const current = await sha256Hex(LOYALTY_CARDS_TERMS_TEXT);
  assertEquals(LOYALTY_CARDS_SIGNED_TEXTS[current]?.version, LOYALTY_CARDS_TERMS_VERSION, "the text to sign is archived");

  const v2 = "8451cba5116c385a189889f9c6ad3ce563b1e9e891b163096222d4e61d191b2f";
  const old = contractViewOf({ signed_at: "2026-11-20T00:00:00Z", terms_version: "package-2026-11", signed_by_email: "owner@example.com", text_sha256: v2 }, LOYALTY_CARDS_TERMS_VERSION);
  assertEquals([old.outdated, old.signed_by_email, old.signed_text], [true, "owner@example.com", LOYALTY_CARDS_SIGNED_TEXTS[v2].text]);
  assertEquals(old.signed_text === LOYALTY_CARDS_TERMS_TEXT, false, "an outdated signature never reads today's text");

  const now = contractViewOf({ signed_at: "2026-12-04T00:00:00Z", terms_version: LOYALTY_CARDS_TERMS_VERSION, text_sha256: current }, LOYALTY_CARDS_TERMS_VERSION);
  assertEquals([now.signed, now.signed_text, now.signed_by_email], [true, LOYALTY_CARDS_TERMS_TEXT, null]);
  // MESITA-5895: a signature Mesita made for the place shows no staff email.
  const staff = contractViewOf({ signed_at: "2026-12-01T00:00:00Z", terms_version: "package-2026-11", signed_by_email: "staff@mesita.ai", signer_role: "superadmin", text_sha256: v2 }, LOYALTY_CARDS_TERMS_VERSION);
  assertEquals([staff.signed_by_email, staff.signed_by_mesita], [null, true]);
  assertEquals([old.signed_by_mesita], [false]);

  assertEquals(signedTextOf({ terms_version: LOYALTY_CARDS_TERMS_VERSION, text_sha256: "0".repeat(64) }), null, "unknown hash");
  assertEquals(signedTextOf({ terms_version: "package-2026-11", text_sha256: current }), null, "hash and version disagree");
  assertEquals(signedTextOf({ terms_version: LOYALTY_CARDS_TERMS_VERSION, text_sha256: null }), null, "no hash");
  assertEquals(contractViewOf(null, LOYALTY_CARDS_TERMS_VERSION).signed_text, null);
});
