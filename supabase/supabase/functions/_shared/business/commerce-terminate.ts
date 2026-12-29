// Ending a place's Merchant account for good (MESITA-7124): the one path of
// business-commerce-terminate (the owner) and admin-commerce-terminate
// (Mesita staff, with a note). Dark behind the `commerce_terminate` flag.
//
//   action "preview"    what ending it now would owe, and what stops it
//   action "terminate"  ends it: the account and the amount the person read
//
// The work is one database transaction, commerce_account_terminate. What this
// adds around it: purchases Stripe already answered are settled first, so a
// paid voucher is credited before the count and never late; a deadlock is
// tried once more; the people it concerns are pushed.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { runInBackground } from "../core/background.ts";
import { errorMessage } from "../core/errors.ts";
import { flagOn } from "../core/flags.ts";
import { json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { paymentsLivemode, paymentsStripeKey, type StripeCall, stripeClient } from "../integrations/stripe/stripe.ts";
import { QUICK, settleQuick } from "../wallet/quick-settle.ts";
import { type OpenPurchase, settleAll } from "../wallet/wallet.ts";
import { sendCommerceNotices } from "./commerce-notices.ts";

const NOTE_MAX = 500;
/** How long the settle may hold the request. */
const SETTLE_BUDGET_MS = 8000;

export const TERMINATE_OFF = { ok: false, code: "not_available", error: "Not available yet" } as const;

/** What each refusal of commerce_account_terminate and _state answers. */
const REFUSALS: Record<string, [number, string]> = {
  bad_request: [400, "Bad request"],
  note_required: [400, "Write a note saying why the account ends"],
  not_available: [404, TERMINATE_OFF.error],
  not_found: [404, "Place not found"],
  owner_only: [403, "Only the place's owner can do this"],
  no_account: [409, "This place has no Merchant account"],
  not_signed: [409, "This Merchant account was never signed, so there is nothing to end"],
  purchase_in_flight: [409, "A guest's payment is still going through. Try again in a few minutes"],
  bill_in_flight: [409, "A guest is paying a bill. Try again when it is done"],
  bid_in_flight: [409, "A bid's card is being charged. Try again in a minute"],
  other_currency: [409, "Guests hold credit here in another currency. Ask Mesita"],
  amount_changed: [409, "The amount changed. Check it and confirm again"],
};

export type CommerceActor = { id: string; role: "owner" | "staff"; note: string | null };

/** Refuses with the code's own status and sentence. */
export function terminateRefusal(code: string, extra: Record<string, unknown> = {}): Response {
  const [status, error] = REFUSALS[code] ?? [409, "That did not go through. Try again"];
  return json({ ...extra, ok: false, code, error }, status);
}

/** The place's last Merchant account as a screen reads it. */
type CommerceView = {
  commerce_account_id: string;
  number: number;
  status: "open" | "payment_due" | "in_collection" | "clearing" | "settled";
  currency: string;
  owed_cents: number;
  guests: number;
  signed: boolean;
  gifts: number;
  bids: number;
  /** What makes an end wait, or null. */
  in_flight: string | null;
  /** Whether there is anything to end: open, and signed or holding credit. */
  can_end: boolean;
  terminated_at: string | null;
  terminated_role: string | null;
  terminated_note: string | null;
  settled_at: string | null;
};

/** commerce_account_state as a view. Pure. */
function commerceView(raw: Record<string, unknown>): CommerceView {
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  const status = raw.status as CommerceView["status"];
  const owed = Number(raw.owed_cents ?? 0);
  return {
    commerce_account_id: String(raw.commerce_account_id),
    number: Number(raw.number),
    status,
    currency: String(raw.currency ?? "mxn").toUpperCase(),
    owed_cents: owed,
    guests: Number(raw.guests ?? 0),
    signed: raw.signed === true,
    gifts: Number(raw.gifts ?? 0),
    bids: Number(raw.bids ?? 0),
    in_flight: text(raw.in_flight),
    can_end: status === "open" && (raw.signed === true || owed > 0),
    terminated_at: text(raw.terminated_at),
    terminated_role: text(raw.terminated_role),
    terminated_note: text(raw.terminated_note),
    settled_at: text(raw.settled_at),
  };
}

/** The place's last Merchant account, or the code that says why not. */
export async function readCommerceState(admin: SupabaseClient, placeId: string): Promise<CommerceView | { code: string }> {
  const { data, error } = await admin.rpc("commerce_account_state", { p_place_id: placeId, p_livemode: paymentsLivemode() });
  if (error) throw new Error(`commerce_account_state: ${error.message}`);
  const raw = (data ?? {}) as Record<string, unknown>;
  return raw.ok === true ? commerceView(raw) : { code: String(raw.code ?? "bad_request") };
}

/** Settles the account's open purchases at Stripe. Best effort: one still
 *  open makes the end answer purchase_in_flight. */
export async function settleFirst(admin: SupabaseClient, stripe: StripeCall, livemode: boolean, accountId: string): Promise<void> {
  const { data, error } = await admin.from("wallet_purchases")
    .select("id, stripe_checkout_session_id, stripe_account_id, created_at, voucher, stripe_payment_intent_id, paid_by")
    .eq("commerce_account_id", accountId).eq("livemode", livemode).in("status", ["opening", "open"]).limit(100);
  if (error) throw new Error(`wallet_purchases: ${error.message}`);
  const rows = (data ?? []) as Array<OpenPurchase & { paid_by: string }>;
  const started = Date.now();
  // MESITA-8110: a Quick Checkout purchase has its own settle step.
  for (const { id } of rows.filter((r) => r.paid_by === QUICK)) {
    if (Date.now() - started > SETTLE_BUDGET_MS) return;
    try {
      await settleQuick({ admin, stripe, livemode }, id);
    } catch (err) {
      console.error("[commerce-terminate] quick_settle", JSON.stringify({ purchase_id: id, error: errorMessage(err) }));
    }
  }
  const others = rows.filter((r) => r.paid_by !== QUICK);
  if (others.length) await settleAll(admin, stripe, others, Date.now(), Math.max(0, SETTLE_BUDGET_MS - (Date.now() - started)));
}

type TerminateResult = {
  place_id: string;
  commerce_account_id: string;
  already: boolean;
  status: string;
  owed_cents: number;
};

/** Answers a preview or an end. The caller proved who `actor` is; `onEnded`
 *  runs after a first end (the admin's event). `input` is the request body. */
export async function handleCommerceTerminate(
  admin: SupabaseClient,
  actor: CommerceActor,
  input: Record<string, unknown>,
  source: string,
  onEnded?: (r: TerminateResult) => Promise<void>,
): Promise<Response> {
  const placeId = input.place_id;
  if (!isUuid(placeId)) return terminateRefusal("bad_request");
  const staff = actor.role === "staff";
  // The staff note is Mesita's own: the owner never reads it.
  const shown = (v: CommerceView) => (staff ? v : { ...v, terminated_note: null });

  if (input.action === "preview") {
    const state = await readCommerceState(admin, placeId);
    return "code" in state ? terminateRefusal(state.code) : json({ ok: true, account: shown(state) });
  }
  const { commerce_account_id: accountId, expected_cents: expected } = input;
  if (input.action !== "terminate" || !isUuid(accountId) || !Number.isInteger(expected) || (expected as number) < 0) {
    return terminateRefusal("bad_request");
  }
  if (staff && (!actor.note || actor.note.length > NOTE_MAX)) return terminateRefusal("note_required");

  const key = paymentsStripeKey();
  if (key) await settleFirst(admin, stripeClient(key), paymentsLivemode(), accountId);
  const call = () =>
    admin.rpc("commerce_account_terminate", {
      p_place_id: placeId,
      p_commerce_account_id: accountId,
      p_expected_cents: expected,
      p_livemode: paymentsLivemode(),
      p_by: actor.id,
      p_role: actor.role,
      p_note: staff ? actor.note : null,
    });
  let { data, error } = await call();
  if (error?.code === "40P01") ({ data, error } = await call());
  if (error) throw new Error(`commerce_account_terminate: ${error.message}`);
  const res = (data ?? {}) as Record<string, unknown>;
  if (res.ok !== true) {
    const { ok: _ok, code, ...detail } = res;
    return terminateRefusal(String(code ?? "bad_request"), detail);
  }
  const ended: TerminateResult = {
    place_id: placeId,
    commerce_account_id: accountId,
    already: res.already === true,
    status: String(res.status),
    owed_cents: Number(res.owed_cents ?? 0),
  };
  console.log(`[${source}]`, JSON.stringify({ ...ended, by: actor.id, role: actor.role }));
  if (!ended.already) {
    if (onEnded) await onEnded(ended);
    runInBackground(sendCommerceNotices(admin, res.notices));
  }
  const state = await readCommerceState(admin, placeId);
  return json({ ok: true, already: ended.already, account: "code" in state ? null : shown(state) });
}

/** The flag, for both doors. */
export async function terminateOn(admin: SupabaseClient): Promise<boolean> {
  return await flagOn(admin, "commerce_terminate");
}
