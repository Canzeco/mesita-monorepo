// THE STORY REWARD (MESITA-5960, split from MESITA-5073), built dark behind
// the flag `story_reward`, which ships off.
//
// One Story Reward for every guest (no VIP, MESITA-5082). The place sets it
// on Business › Offers: Off, MX$20, MX$50 or MX$100 (place_settings
// .post_reward_cents, Off by default). After the bill closes, the waiter's
// Receipt shows "Posted a Story": the guest shows a public Story that tags
// the place, and the waiter is the check (no AI, no Meta webhook). A scan
// token is no proof of a waiter (the guest can mint one from their own QR or
// bill), so the tick counts only from the phone that sent this bill (its
// token's hash is the bill's staff_key_hash) on a bill a waiter's code
// handled (waiter_code_id). The tick
// (service-bill-story → pay_bill_story_reward) writes one `story` credit at
// the place through the ledger, landing 3 hours after the bill closed. Once
// per bill, once per guest per place per day, within the place's credit
// lines. Google reviews are never rewarded.
//
// Flag off: nothing here answers anything but "off". The business setting is
// not in the Offers read and its save answers 404 not_available, the waiter's
// read carries no story and the tick answers 404 not_available (the database
// refuses it too, internal.story_reward_on()), and the guest's offer read
// carries no post_reward. Nothing pays.
//
// MXN only: the three amounts are pesos. A place in another currency reads
// as having no Story Reward.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { failWithRequestId, json } from "../core/http.ts";
import { flagOn, flagOnOrThrow } from "../core/flags.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../business/place-access.ts";
import { readVoucherPlace } from "../wallet/wallet.ts";
import { isUuid } from "../places/place-id.ts";
import { writePlaceSwitches } from "../places/place-doc.ts";
import { type BillRow, billRefusal, billStaff, readBill } from "./pay-bill.ts";
import { callTabRpc } from "./tab.ts";

/** The amounts a place may set, centavos of MXN (MX$20, MX$50, MX$100). */
export const STORY_REWARD_CENTS = [2000, 5000, 10000] as const;
export type StoryRewardCents = (typeof STORY_REWARD_CENTS)[number];
/** The one currency the Story Reward runs in. */
export const STORY_REWARD_CURRENCY = "mxn";
/** How long after the bill closes the credit lands, and the tick's window. */
export const STORY_REWARD_WAIT_SEC = 3 * 60 * 60;

/** An amount the place may set: one of STORY_REWARD_CENTS. Pure. */
export function isStoryRewardCents(v: unknown): v is StoryRewardCents {
  return typeof v === "number" && (STORY_REWARD_CENTS as readonly number[]).includes(v);
}

/** The stored setting as the server reads it: a known amount, else Off. Pure. */
export function storyRewardOf(raw: unknown): StoryRewardCents | null {
  return isStoryRewardCents(raw) ? raw : null;
}

/** Whether a place in `currency` can run the Story Reward. Pure. */
export function storyCurrencyOk(currency: unknown): boolean {
  return typeof currency === "string" && currency.toLowerCase() === STORY_REWARD_CURRENCY;
}

/** The place's setting, read now. A failed read throws. */
export async function readStoryReward(admin: SupabaseClient, placeId: string): Promise<StoryRewardCents | null> {
  const { data, error } = await admin.from("place_settings").select("post_reward_cents").eq("place_id", placeId).maybeSingle();
  if (error) throw new Error(`place_settings: ${error.message}`);
  return storyRewardOf((data as { post_reward_cents?: unknown } | null)?.post_reward_cents);
}

// ── Business › Offers ───────────────────────────────────────────────────────

/** The Offers page's Story Reward card: the setting and the choices, or null
 *  while the flag is off or the place is not in MXN (the card is hidden). */
export type StoryRewardView = { cents: StoryRewardCents | null; options: readonly StoryRewardCents[] } | null;

/** For business-payments-get. Never throws: a failed read hides the card. */
export async function readStoryRewardView(admin: SupabaseClient, placeId: string, currency: string): Promise<StoryRewardView> {
  try {
    if (!storyCurrencyOk(currency)) return null;
    if (!(await flagOn(admin, "story_reward"))) return null;
    return { cents: await readStoryReward(admin, placeId), options: STORY_REWARD_CENTS };
  } catch (err) {
    console.error("[story-reward] view not read:", err instanceof Error ? err.message : String(err));
    return null;
  }
}

/** business-payment-set's `post_reward` key (the caller has checked the place
 *  and that it may manage it). `cents` is null (Off) or one of
 *  STORY_REWARD_CENTS. Answers the status and body to send. */
export async function setStoryReward(
  admin: SupabaseClient,
  ctx: { placeId: string; userId: string; currency: string },
  cents: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (cents !== null && !isStoryRewardCents(cents)) {
    return { status: 400, body: { ok: false, code: "invalid", error: "Pick Off, MX$20, MX$50 or MX$100" } };
  }
  if (!(await flagOnOrThrow(admin, "story_reward"))) {
    return { status: 404, body: { ok: false, code: "not_available", error: "Story Reward is not on yet" } };
  }
  if (!storyCurrencyOk(ctx.currency)) {
    return { status: 409, body: { ok: false, code: "currency_unsupported", error: "Story Reward runs in Mexican pesos only for now" } };
  }
  const { error } = await writePlaceSwitches(admin, ctx.placeId, {
    post_reward_cents: cents,
    updated_at: new Date().toISOString(),
    updated_by: ctx.userId,
  });
  if (error) throw new Error(`place_settings: ${error.message}`);
  console.log("[story-reward] set", JSON.stringify({ place_id: ctx.placeId, cents, by: ctx.userId }));
  return { status: 200, body: { ok: true, post_reward: { cents, options: STORY_REWARD_CENTS } } };
}

/** business-payment-set's door for `post_reward`: the caller must manage the
 *  place (an editor gets 403 owner_only), then setStoryReward. */
export async function storyRewardSetDoor(
  admin: SupabaseClient,
  user: Parameters<typeof requirePlaceAccess>[1],
  placeId: string,
  cents: unknown,
): Promise<Response> {
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();
  try {
    const place = await readVoucherPlace(admin, placeId);
    if (!place.ok) throw new Error(place.error);
    const r = await setStoryReward(admin, { placeId, userId: user.id, currency: String(place.place?.currency ?? "MXN") }, cents);
    return json(r.body, r.status);
  } catch (err) {
    return failWithRequestId("business-payment-set", "Couldn't save the Story Reward. Try again.", err);
  }
}

// ── The guest's offer ───────────────────────────────────────────────────────

/** The guest's Post row: the place's reward, or null (flag off, Off, not MXN,
 *  or a failed read: no row). For the offer reads (voucherOffer). */
export async function readOfferStoryReward(admin: SupabaseClient, placeId: string, currency: string): Promise<{ amount_cents: StoryRewardCents } | null> {
  try {
    if (!storyCurrencyOk(currency)) return null;
    if (!(await flagOn(admin, "story_reward"))) return null;
    const cents = await readStoryReward(admin, placeId);
    return cents === null ? null : { amount_cents: cents };
  } catch (err) {
    console.error("[story-reward] offer not read:", JSON.stringify({ place_id: placeId, error: err instanceof Error ? err.message : String(err) }));
    return null;
  }
}

// ── The waiter's Receipt ────────────────────────────────────────────────────

/** What the waiter's Receipt shows: `can` (the tick is offered, for
 *  `amount_cents`), `done` (this bill earned it; lands at `available_at`), or
 *  null (no tick: flag off, not paid, past the window, Off, not MXN). */
export type BillStory = { state: "can" | "done"; amount_cents: number; available_at: string | null } | null;

/** Whether the tick can still be offered on a bill closed at `paidAt`. Pure. */
export function storyWindowOpen(paidAt: string | null, nowMs: number): boolean {
  if (!paidAt) return false;
  const at = Date.parse(paidAt);
  return Number.isFinite(at) && nowMs < at + STORY_REWARD_WAIT_SEC * 1000;
}

/** For service-bill-get. Reads nothing past the flag while it is off, and
 *  nothing at all on a bill that is not paid. Never throws: a failed read
 *  shows no tick (the tap would be refused by the database anyway). */
export async function readBillStory(
  admin: SupabaseClient,
  b: Pick<BillRow, "id" | "place_id" | "status" | "paid_at" | "currency" | "waiter_code_id">,
  nowMs: number,
): Promise<BillStory> {
  if (b.status !== "paid" || !storyCurrencyOk(b.currency)) return null;
  try {
    if (!(await flagOn(admin, "story_reward"))) return null;
    const { data, error } = await admin.from("pay_bill_stories").select("amount_cents, available_at").eq("bill_id", b.id).maybeSingle();
    if (error) throw new Error(`pay_bill_stories: ${error.message}`);
    const done = data as { amount_cents?: unknown; available_at?: unknown } | null;
    if (done && typeof done.amount_cents === "number") {
      return { state: "done", amount_cents: done.amount_cents, available_at: typeof done.available_at === "string" ? done.available_at : null };
    }
    // No waiter's code on the bill: the tick would be refused code_needed.
    if (!b.waiter_code_id || !storyWindowOpen(b.paid_at, nowMs)) return null;
    const cents = await readStoryReward(admin, b.place_id);
    return cents === null ? null : { state: "can", amount_cents: cents, available_at: null };
  } catch (err) {
    console.error("[story-reward] bill story not read:", JSON.stringify({ bill_id: b.id, error: err instanceof Error ? err.message : String(err) }));
    return null;
  }
}

/** The tick's refusals: status and the sentence the waiter reads. */
const STORY_REFUSALS: Record<string, [number, string]> = {
  not_available: [404, "Story Reward is not on yet"],
  gone: [404, "This bill is gone"],
  not_this_phone: [403, "Tick it on the phone that sent this bill"],
  code_needed: [409, "No waiter's code on this bill: no Story Reward"],
  not_paid: [409, "Close the bill first"],
  too_late: [409, "Too late for a Story Reward on this bill"],
  reward_off: [409, "This place has no Story Reward"],
  currency_unsupported: [409, "Story Reward runs in Mexican pesos only for now"],
  already_today: [409, "This guest already earned today's Story Reward here"],
  no_room: [409, "This place can't give more credit right now"],
};

export function storyRefusal(code: string): { status: number; body: Record<string, unknown> } {
  const [status, error] = STORY_REFUSALS[code] ?? [409, "That did not go through. Try again."];
  return { status, body: { ok: false, code, error } };
}

/** service-bill-story's door: the body's shape, then the scan token, then the
 *  flag, then the tick under the database's locks. The token comes first, so
 *  a caller with no valid token hears scan_needed whether the flag is on or
 *  off. A failed flag read throws: the door answers 500 and writes nothing. */
export async function billStoryDoor(
  admin: SupabaseClient,
  serviceKey: string,
  body: Record<string, unknown>,
  nowMs: number,
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!isUuid(body.bill_id)) return { status: 400, body: { ok: false, code: "bad_request", error: "That is not a bill" } };
  const staff = await billStaff(serviceKey, body, nowMs);
  if (!staff) return { status: 403, body: { ok: false, code: "scan_needed", error: "Scan the guest's QR again" } };
  if (!(await flagOnOrThrow(admin, "story_reward"))) return storyRefusal("not_available");
  const bill = await readBill(admin, body.bill_id);
  if (!bill || bill.place_id !== staff.placeId) return billRefusal({ code: "gone" });
  const r = await callTabRpc(admin, "pay_bill_story_reward", {
    p_bill_id: bill.id,
    p_place_id: staff.placeId,
    // The phone this token names: the database pays only the one that sent the bill.
    p_key_hash: staff.keyHash,
    // The server's own time, never a client's.
    p_now: new Date(nowMs).toISOString(),
  });
  console.log("[service-bill-story]", JSON.stringify({ bill_id: bill.id, place_id: staff.placeId, outcome: r.ok === true ? r.outcome : r.code }));
  if (r.ok === true) {
    return {
      status: 200,
      body: {
        ok: true,
        outcome: r.outcome,
        story: { state: "done", amount_cents: typeof r.amount_cents === "number" ? r.amount_cents : null, available_at: typeof r.available_at === "string" ? r.available_at : null },
      },
    };
  }
  return storyRefusal(typeof r.code === "string" ? r.code : "refused");
}
