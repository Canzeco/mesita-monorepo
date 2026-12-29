// A Quick Checkout voucher after the payment (MESITA-8110): the return page
// (readQuick), a corrected address (setQuickEmail), the page behind
// mesita.ai/v/<key> (readLink) and taking the credit (claimLink). One thin
// Edge Function each; the logic is here so a test can drive it.
//
// Two secrets open two different things. The paying browser proves itself
// with the session's id AND its own secret, and only then sees the key. The
// key alone shows the voucher and takes it, and shows nothing about who paid:
// no address, no session, no purchase.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { runInBackground } from "../core/background.ts";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { readEmail } from "../core/input.ts";
import { limitGiveBack, limitSubjectId, limitTake } from "../core/limits.ts";
import { timingSafeEqual } from "../core/timing-safe-equal.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { sendCreditArrivedPush } from "./credit-push.ts";
import type { MoneyCode } from "./money-codes.ts";
import { type LinkState, QUICK, readLinkState, settleQuick } from "./quick-settle.ts";
import { type QuickDoorDeps, refuse } from "./quick-start.ts";
import { sendVoucherLinkEmails } from "./voucher-link-email.ts";
import { hashBrowserKey, hashVoucherKey, isVoucherKey, maskEmail, newVoucherKey, openVoucherKey, voucherLinkUrl } from "./voucher-link.ts";
import { readWalletPlaces } from "./wallet.ts";

const CLAIM_LIMIT = "voucher_link_claims_per_account_day";
/** The first address and three changes. */
const EMAIL_VERSIONS = 4;

const GONE = () => refuse(404, "gone", "That link isn't here.");
const STRIPE_DOWN = () => refuse(503, "stripe_unavailable", "We couldn't reach the bank. Try again.");
const badBody = (field: string) => refuse(400, "bad_body", `${field} is missing or wrong`, { field });

type LinkRow = { purchase_id: string; browser_hash: string; key_sealed: string | null; payer_email: string | null };

/** What both pages show of a voucher: what is left of it after refunds. */
async function voucherFacts(admin: SupabaseClient, s: LinkState): Promise<Record<string, unknown>> {
  const places = await readWalletPlaces(admin, [s.place_id]);
  if (!places.ok) console.error("[quick-link] place_read", places.error);
  const p = places.ok ? places.places.get(s.place_id) : undefined;
  return {
    state: s.state,
    kind: s.kind,
    place: p ? { id: p.id, slug: p.slug, name: p.name, photo: p.photo } : null,
    voucher: s.voucher,
    currency: s.currency,
    price_cents: s.price_left_cents,
    bonus_cents: s.bonus_left_cents,
    bonus_at: s.bonus_at,
    test_mode: !s.livemode,
  };
}

/** The purchase of the browser that paid: both secrets, or nothing. */
async function payersLink(deps: QuickDoorDeps, body: Record<string, unknown>): Promise<{ link: LinkRow; paid: boolean } | Response> {
  const sessionId = body.session_id;
  if (typeof sessionId !== "string" || !/^cs_[A-Za-z0-9_]{1,250}$/.test(sessionId)) return badBody("session_id");
  if (!isVoucherKey(body.browser_key)) return badBody("browser_key");
  const { data, error } = await deps.admin.from("wallet_purchases").select("id, livemode, paid_at")
    .eq("stripe_checkout_session_id", sessionId).eq("paid_by", QUICK).maybeSingle();
  if (error) throw new Error(`quick_purchase_read: ${error.message}`);
  const purchase = data as { id: string; livemode: boolean; paid_at: string | null } | null;
  if (!purchase || purchase.livemode !== deps.livemode) return GONE();
  const { data: l, error: linkError } = await deps.admin.from("voucher_links").select("purchase_id, browser_hash, key_sealed, payer_email")
    .eq("purchase_id", purchase.id).maybeSingle();
  if (linkError) throw new Error(`voucher_link_read: ${linkError.message}`);
  const link = l as LinkRow | null;
  if (!link || !timingSafeEqual(link.browser_hash, await hashBrowserKey(body.browser_key, deps.secret))) return GONE();
  return { link, paid: purchase.paid_at !== null };
}

/** consumer-voucher-quick-get: the return page. An unpaid purchase is settled
 *  live, so the visitor does not wait for Stripe's event; when Stripe does
 *  not answer, the stored state does. */
export async function readQuick(deps: QuickDoorDeps, body: Record<string, unknown>): Promise<Response> {
  const found = await payersLink(deps, body);
  if (found instanceof Response) return found;
  let { link } = found;
  if (!found.paid && deps.stripe) {
    try {
      const outcome = await settleQuick({ ...deps, stripe: deps.stripe }, link.purchase_id);
      if (outcome === "credited" || outcome === "already_paid") {
        // The settle just wrote the payer's address.
        const again = await payersLink(deps, body);
        if (again instanceof Response) return again;
        link = again.link;
      }
    } catch (err) {
      console.error("[quick-link] live_settle", JSON.stringify({ purchase_id: link.purchase_id, error: errorMessage(err) }));
    }
  }
  const state = await readLinkState(deps.admin, link.purchase_id);
  if (!state) return GONE();
  const answer: Record<string, unknown> = { ok: true, ...(await voucherFacts(deps.admin, state)), email_status: state.email_status };
  if (state.state === "ready") {
    // A seal that does not open (the service key changed) is no error: the
    // page offers a new link instead.
    const key = await openVoucherKey(link.key_sealed, deps.secret);
    if (!key) console.error("[quick-link] seal_not_opened", JSON.stringify({ purchase_id: link.purchase_id }));
    Object.assign(answer, {
      key,
      link: key ? voucherLinkUrl(key) : null,
      email: maskEmail(link.payer_email),
      email_changes_left: Math.max(0, EMAIL_VERSIONS - (state.email_version ?? 1)),
    });
  }
  return json(answer);
}

const EMAIL_REFUSALS: Record<string, { status: number; code: MoneyCode; error: string }> = {
  email: { status: 400, code: "email", error: "That doesn't look like an email address." },
  not_ready: { status: 409, code: "not_ready", error: "This credit isn't ready yet." },
  claimed: { status: 409, code: "claimed", error: "Someone already took this credit." },
  refunded: { status: 409, code: "refunded", error: "This payment was refunded." },
  disputed: { status: 409, code: "disputed", error: "This payment is disputed." },
  too_many_changes: { status: 429, code: "too_many_changes", error: "This email can't be changed again." },
};

/** consumer-voucher-quick-email-set: the link to another address, or again to
 *  the same one. The key changes, so the link already sent stops working. */
export async function setQuickEmail(deps: QuickDoorDeps, body: Record<string, unknown>): Promise<Response> {
  const found = await payersLink(deps, body);
  if (found instanceof Response) return found;
  const email = readEmail(body.email);
  const refusal = (code: string) => {
    const r = EMAIL_REFUSALS[code];
    return r ? refuse(r.status, r.code, r.error) : GONE();
  };
  if (!email || email.length > 254) return refusal("email");
  if (!deps.mailReady) return refuse(503, "email_not_ready", "We can't send email right now. Try later.");

  const next = await newVoucherKey(deps.secret);
  const { data, error } = await deps.admin.rpc("voucher_link_email_replace", {
    p_purchase_id: found.link.purchase_id,
    p_browser_hash: found.link.browser_hash,
    p_email: email,
    p_key_hash: next.hash,
    p_key_sealed: next.sealed,
  });
  if (error) throw new Error(`voucher_link_email_replace: ${error.message}`);
  const res = data as { ok?: boolean; code?: string; email_version?: number } | null;
  if (!res?.ok) return refusal(res?.code ?? "gone");
  runInBackground(sendVoucherLinkEmails(deps.admin, { purchaseId: found.link.purchase_id }));
  return json({
    ok: true,
    key: next.key,
    link: voucherLinkUrl(next.key),
    email: maskEmail(email),
    email_status: "pending",
    email_changes_left: Math.max(0, EMAIL_VERSIONS - (res.email_version ?? EMAIL_VERSIONS)),
  });
}

/** The voucher behind a key. Unknown, replaced, of the other Stripe mode or
 *  never paid: all the same null. */
async function linkByKey(deps: QuickDoorDeps, keyHash: string): Promise<LinkState | null> {
  const { data, error } = await deps.admin.from("voucher_links").select("purchase_id").eq("key_hash", keyHash).maybeSingle();
  if (error) throw new Error(`voucher_link_read: ${error.message}`);
  const id = (data as { purchase_id: string } | null)?.purchase_id;
  const state = id ? await readLinkState(deps.admin, id) : null;
  return state && state.livemode === deps.livemode ? state : null;
}

/** consumer-voucher-link-get: looks at a link. It takes nothing. */
export async function readLink(deps: QuickDoorDeps, body: Record<string, unknown>): Promise<Response> {
  if (!isVoucherKey(body.key)) return badBody("key");
  const state = await linkByKey(deps, await hashVoucherKey(body.key, deps.secret));
  if (!state || state.state === "waiting" || state.state === "expired") return GONE();
  return json({ ok: true, ...(await voucherFacts(deps.admin, state)) });
}

const CLAIM_REFUSALS: Record<string, { status: number; code: MoneyCode; error: string }> = {
  gone: { status: 404, code: "gone", error: "That link isn't here." },
  claimed: { status: 409, code: "claimed", error: "Someone already took this credit." },
  not_paid: { status: 409, code: "not_paid", error: "This payment isn't confirmed." },
  refunded: { status: 409, code: "refunded", error: "This payment was refunded." },
  disputed: { status: 409, code: "disputed", error: "This payment is disputed, so its credit can't be taken now." },
  place_closed: { status: 409, code: "place_closed", error: "This place's account ended. Write to Mesita and we'll help you." },
};
const claimRefusal = (code: string | undefined): Response => {
  const r = CLAIM_REFUSALS[code ?? ""];
  if (!r) throw new Error(`wallet_voucher_claim: ${code ?? "unknown"}`);
  return refuse(r.status, r.code, r.error);
};

/** consumer-voucher-link-claim past the sign-in: `userId` takes the credit.
 *  Stripe is asked first, so a refund or a dispute Mesita has not heard of
 *  yet is applied before anybody can hold the credit. */
export async function claimLink(deps: QuickDoorDeps, userId: string, body: Record<string, unknown>): Promise<Response> {
  const { admin } = deps;
  if (!isVoucherKey(body.key)) return badBody("key");
  const keyHash = await hashVoucherKey(body.key, deps.secret);
  const state = await linkByKey(deps, keyHash);
  if (!state) return claimRefusal("gone");
  // Taken already: the database says by whom, with no slot and no Stripe.
  if (state.claimed) return await take(deps, userId, keyHash);

  const subject = limitSubjectId(userId);
  const slot = await limitTake(admin, CLAIM_LIMIT, subject, state.purchase_id);
  if (slot.status === "refused") return refuse(429, "daily_limit", "You've taken as many as you can today. Try again later.", { retry_at: slot.retryAt });
  if (slot.status === "failed") throw new Error(slot.error);
  let taken = false;
  try {
    const stop = await lookAtStripe(deps, state);
    if (stop) return stop;
    const res = await take(deps, userId, keyHash);
    taken = res.ok;
    return res;
  } finally {
    if (!taken) {
      const back = await limitGiveBack(admin, CLAIM_LIMIT, subject, state.purchase_id);
      if (!back.ok) console.error("[quick-link] limit_give_back", back.error);
    }
  }
}

/** The live look before a claim; null when the claim may go on. */
async function lookAtStripe(deps: QuickDoorDeps, state: LinkState): Promise<Response | null> {
  if (!deps.stripe) return STRIPE_DOWN();
  try {
    const outcome = await settleQuick({ ...deps, stripe: deps.stripe as StripeCall }, state.purchase_id);
    return outcome === "credited" || outcome === "already_paid" ? null : claimRefusal("not_paid");
  } catch (err) {
    console.error("[quick-link] claim_look", JSON.stringify({ purchase_id: state.purchase_id, error: errorMessage(err) }));
    // Stripe will never answer for this account again (it was disconnected).
    // The place owes credit it was already paid for, whatever its Stripe
    // access is, so the stored state decides and staff hear of it.
    const paid = !["waiting", "expired", "checking"].includes(state.state);
    if (!paid || !(err instanceof StripeError) || (err.httpStatus !== 403 && err.httpStatus !== 404)) return STRIPE_DOWN();
    const { error } = await deps.admin.rpc("wallet_note_finding", {
      p_check: "voucher_taken_unchecked",
      p_subject_kind: "purchase",
      p_subject_id: state.purchase_id,
      p_detail: { place_id: state.place_id, currency: state.currency, amount_cents: state.price_left_cents + state.bonus_left_cents, stripe_status: err.httpStatus },
    });
    if (error) throw new Error(`wallet_note_finding: ${error.message}`);
    return null;
  }
}

async function take(deps: QuickDoorDeps, userId: string, keyHash: string): Promise<Response> {
  const { data, error } = await deps.admin.rpc("wallet_voucher_claim", { p_key_hash: keyHash, p_consumer_id: userId, p_livemode: deps.livemode });
  if (error) throw new Error(`wallet_voucher_claim: ${error.message}`);
  const res = data as {
    ok?: boolean; code?: string; outcome?: "claimed" | "already_claimed"; kind?: "credit" | "refund"; purchase_id?: string; place_id?: string;
    voucher?: string; currency?: string; price_left_cents?: number; bonus_left_cents?: number; bonus_at?: string | null; notification_id?: string;
  } | null;
  if (!res?.ok) return claimRefusal(res?.code);
  if (res.notification_id) {
    runInBackground(sendCreditArrivedPush(deps.admin, { notification_id: res.notification_id, consumer_id: userId }));
  }
  console.log("[quick-link]", JSON.stringify({ outcome: res.outcome, purchase_id: res.purchase_id, kind: res.kind }));
  return json({
    ok: true,
    outcome: res.outcome,
    kind: res.kind,
    purchase_id: res.purchase_id,
    place_id: res.place_id,
    voucher: res.voucher,
    currency: res.currency,
    price_cents: res.price_left_cents,
    bonus_cents: res.bonus_left_cents,
    bonus_at: res.bonus_at ?? null,
    bonus_landed: typeof res.bonus_at === "string" && Date.parse(res.bonus_at) <= deps.now(),
    test_mode: !deps.livemode,
  });
}
