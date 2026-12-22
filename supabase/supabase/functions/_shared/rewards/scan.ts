// The scan: Mesita Service reads a guest's card QR (MESITA-7703).
//
// "The scan itself counts" (Pato): opening the card on service.mesita.ai
// counts today's visit with no tap. The database decides what counts
// (reward_visit): one visit a day on the place's calendar, nothing on a full
// card. A full card shows Given, and Given is reward_redeem.
//
// Who may scan: anyone holding the card's QR, as with the Pay QR (no waiter
// codes, no paired phones). The one caller refused is the card's own guest
// when their session rides the call. A guest who scans their own card from a
// browser with no session is not stopped: the cost is one visit a day, and
// closing it needs the waiter's side to prove itself, which Mesita does not
// do. docs/rewards/README.md says so.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { bearerToken, isAnonymousBearer, verifyBearer } from "../core/auth.ts";
import { readGuestFirstName } from "./guests.ts";
import { checkCardCode } from "./card-code.ts";
import { callRewardRpc, type MembershipRow, readMembership, readRewardPlace, readRewardSettings, type RewardPlace, type RewardSettings } from "./rewards.ts";

export type ScanDeps = {
  secret: string;
  readMembership: (id: string) => Promise<MembershipRow | null>;
  readPlace: (placeId: string) => Promise<RewardPlace | null>;
  readSettings: (placeId: string) => Promise<RewardSettings>;
  readFirstName: (consumerId: string) => Promise<string | null>;
  rpc: (fn: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
};

const GONE = () => json({ ok: false, code: "card_gone", error: "That card doesn't scan. Ask the guest to open their card again." }, 404);

/** The card a code names, when the code is ours and still the card's. */
export async function cardOfCode(deps: Pick<ScanDeps, "secret" | "readMembership">, code: unknown): Promise<MembershipRow | null> {
  const named = await checkCardCode(deps.secret, code);
  if (!named) return null;
  const m = await deps.readMembership(named.membershipId);
  return m && m.code_epoch === named.epoch ? m : null;
}

async function answer(deps: ScanDeps, m: MembershipRow, r: Record<string, unknown>, outcome: string): Promise<Response> {
  const [place, settings, firstName] = await Promise.all([deps.readPlace(m.place_id), deps.readSettings(m.place_id), deps.readFirstName(m.consumer_id)]);
  const visits = Number(r.visits ?? m.visits);
  const toFill = Number(r.visits_to_fill ?? m.visits_to_fill);
  return json({
    ok: true,
    outcome,
    place: { id: m.place_id, name: place?.name ?? null },
    guest: { first_name: firstName },
    visits,
    visits_to_fill: toFill,
    cycle: Number(r.cycle ?? m.cycle),
    full: visits === toFill,
    reward_line: settings.reward_line,
  });
}

/**
 * service-reward-scan. Outcomes, all 200 with the card as it now stands:
 *   counted · filled (this visit filled the card) · already_today · full
 * Refusals: 404 card_gone (no such card, or its code was ended) ·
 *   409 card_left (the guest left) · 409 card_off (the place's card is off).
 */
export async function scanCard(deps: ScanDeps, code: unknown): Promise<Response> {
  const m = await cardOfCode(deps, code);
  if (!m) return GONE();
  const r = await deps.rpc("reward_visit", { p_membership_id: m.id, p_place_id: m.place_id });
  const outcome = String(r.outcome);
  console.log("[service-reward-scan]", JSON.stringify({ outcome, place_id: m.place_id }));
  if (outcome === "counted" || outcome === "filled" || outcome === "already_today" || outcome === "full") return await answer(deps, m, r, outcome);
  if (outcome === "left") return json({ ok: false, code: "card_left", error: "This guest left the card. They can join again from the place's QR." }, 409);
  if (outcome === "off") return json({ ok: false, code: "card_off", error: "This place's card is off right now." }, 409);
  if (outcome === "not_member") return GONE();
  throw new Error(`reward_visit: unknown outcome ${outcome}`);
}

/**
 * service-reward-redeem: Given. 200 redeemed with the new, empty card ·
 * 409 not_full (nothing to give: the card as it stands rides along) · 404 card_gone.
 */
export async function redeemCard(deps: ScanDeps, code: unknown): Promise<Response> {
  const m = await cardOfCode(deps, code);
  if (!m) return GONE();
  const r = await deps.rpc("reward_redeem", { p_membership_id: m.id, p_place_id: m.place_id });
  const outcome = String(r.outcome);
  console.log("[service-reward-redeem]", JSON.stringify({ outcome, place_id: m.place_id }));
  if (outcome === "redeemed") return await answer(deps, m, r, outcome);
  if (outcome === "not_full") {
    return json({ ok: false, code: "not_full", error: "This card isn't full yet.", visits: Number(r.visits), visits_to_fill: Number(r.visits_to_fill) }, 409);
  }
  if (outcome === "not_member") return GONE();
  throw new Error(`reward_redeem: unknown outcome ${outcome}`);
}

/** The 403 a guest gets for scanning their own card with their session on
 *  the call; null for anyone else, and for a call with no session. */
export async function ownCardRefusal(req: Request, env: { url: string; anonKey: string }, guestId: string): Promise<Response | null> {
  const token = bearerToken(req);
  if (isAnonymousBearer(token, req, env.anonKey)) return null;
  const user = await verifyBearer(token!, env);
  if (!user || user.is_anonymous || user.id !== guestId) return null;
  return json({ ok: false, code: "own_card", error: "The place scans your card. You can't scan your own." }, 403);
}

/** The scan's reads and writes against the database. */
export function scanDeps(admin: SupabaseClient, secret: string): ScanDeps {
  return {
    secret,
    readMembership: (id) => readMembership(admin, { id }),
    readPlace: (placeId) => readRewardPlace(admin, placeId),
    readSettings: (placeId) => readRewardSettings(admin, placeId),
    readFirstName: (consumerId) => readGuestFirstName(admin, consumerId),
    rpc: (fn, args) => callRewardRpc(admin, fn, args),
  };
}
