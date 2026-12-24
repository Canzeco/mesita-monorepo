// The scan: Mesita Service reads a guest's card QR (MESITA-7703, MESITA-7731).
//
// "The scan itself counts" (Pato): opening the card on service.mesita.ai
// counts today's visit with no tap. The database decides what counts
// (reward_visit): one visit a day on the place's calendar, nothing on a full
// card. A full card shows Given, and Given is reward_redeem.
//
// THE ORDER, the same for both: the body, the secret, the code's signature,
// the per-card limit, the card and its epoch, whether Rewards is on there,
// then the one database call. A forged code costs no database call and spends
// no card's tries. Where Rewards is not on, the scan answers from the card it
// read, `full` or `paused`, and never calls reward_visit. Given does not ask
// the switch at all: what a guest filled is owed under every switch.
//
// Who may scan: anyone holding the card's QR, as with the Pay QR (no waiter
// codes, no paired phones). The card's own guest is refused only when their
// session rides the call, and Mesita Service sends none, so that refusal
// never fires from it. What stands against a guest who scans their own card
// is scanner_id, a random number the scanning browser keeps: a hint, never a
// proof. docs/rewards/doors.md says what a photo of a code can do.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { bearerToken, type EFEnv, isAnonymousBearer, verifyBearer } from "../core/auth.ts";
import { callerLimitRefusal, limitSubjectId } from "../core/limits.ts";
import { isUuid } from "../places/place-id.ts";
import { readGuestFirstName } from "./guests.ts";
import { checkCardCode } from "./card-code.ts";
import { readRewardsGate, requireCardSecret, tryAgainRefusal } from "./gate.ts";
import { passChanged } from "./pass-notify.ts";
import { callRewardRpc, type MembershipRow, readMembership, readRewardPlace, readRewardSettings, type RewardPlace, type RewardSettings } from "./rewards.ts";

export type ScanDeps = {
  /** The key, or the 503 to answer while it is not set. */
  secret: () => string | Response;
  /** The per-card limit's 429, or null. */
  limit: (membershipId: string) => Promise<Response | null>;
  readMembership: (id: string) => Promise<MembershipRow | null>;
  /** The 403 for the card's own guest, or null. */
  ownCard: (guestId: string) => Promise<Response | null>;
  /** Whether Rewards is on at the place; null when that could not be read. */
  rewardsOn: (placeId: string) => Promise<boolean | null>;
  readPlace: (placeId: string) => Promise<RewardPlace | null>;
  readSettings: (placeId: string) => Promise<RewardSettings>;
  readFirstName: (consumerId: string) => Promise<string | null>;
  rpc: (fn: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  /** The card changed: its wallet passes follow, in the background (pass-notify.ts). */
  changed?: (membershipId: string) => void;
};

const GONE = () => json({ ok: false, code: "card_gone", error: "That card doesn't scan. Ask the guest to open their card again." }, 404);
const badRequest = (error: string) => json({ ok: false, code: "bad_request", error }, 400);

/** The scanning browser's number; anything malformed is none and never blocks a scan. */
const scannerIdOf = (v: unknown): string | null => (isUuid(v) ? v.toLowerCase() : null);

/** The card a code names, or the refusal: every step before the switch. */
async function cardOfCode(deps: ScanDeps, code: unknown): Promise<MembershipRow | Response> {
  if (typeof code !== "string") return badRequest("Scan the guest's card again");
  const secret = deps.secret();
  if (secret instanceof Response) return secret;
  const named = await checkCardCode(secret, code);
  if (!named) return GONE();
  const limited = await deps.limit(named.membershipId);
  if (limited) return limited;
  const m = await deps.readMembership(named.membershipId);
  if (!m || m.code_epoch !== named.epoch) return GONE();
  return (await deps.ownCard(m.consumer_id)) ?? m;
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
    ...(r.given_at ? { given_at: String(r.given_at) } : {}),
  });
}

/**
 * service-reward-scan. Outcomes, all 200 with the card as it now stands:
 *   counted · filled (this visit filled the card) · already_today · full ·
 *   paused (Rewards is off at this place; nothing was counted)
 * Refusals: 400 bad_request · 403 own_card · 404 card_gone (no such card, or
 *   its code was ended) · 409 card_left (the guest left) · 409 card_off (the
 *   place's card is off) · 429 card_scan_limit · 503 not_ready | try_again.
 */
export async function scanCard(deps: ScanDeps, body: Record<string, unknown>): Promise<Response> {
  const m = await cardOfCode(deps, body.code);
  if (m instanceof Response) return m;
  const on = await deps.rewardsOn(m.place_id);
  if (on === null) return tryAgainRefusal();
  const r = on
    ? await deps.rpc("reward_visit", { p_membership_id: m.id, p_place_id: m.place_id, p_scanner_id: scannerIdOf(body.scanner_id) })
    : { outcome: m.full_at !== null ? "full" : "paused" };
  const outcome = String(r.outcome);
  console.log("[service-reward-scan]", JSON.stringify({ outcome, place_id: m.place_id }));
  if (outcome === "counted" || outcome === "filled") deps.changed?.(m.id);
  if (["counted", "filled", "already_today", "full", "paused"].includes(outcome)) return await answer(deps, m, r, outcome);
  if (outcome === "left") return json({ ok: false, code: "card_left", error: "This guest left the card. They can get it again with the place's QR." }, 409);
  if (outcome === "off") return json({ ok: false, code: "card_off", error: "This place's card is off right now." }, 409);
  if (outcome === "not_member") return GONE();
  throw new Error(`reward_visit: unknown outcome ${outcome}`);
}

/**
 * service-reward-redeem: Given, for the `cycle` the staff saw. 200 redeemed
 * with the new, empty card, and again to the same browser asking twice · 200
 * already_given, with given_at, to any other · 409 not_full (nothing to give:
 * the card as it stands rides along) · the scan's refusals for the code.
 */
export async function redeemCard(deps: ScanDeps, body: Record<string, unknown>): Promise<Response> {
  const cycle = body.cycle ?? null;
  if (cycle !== null && !(Number.isInteger(cycle) && (cycle as number) >= 1 && (cycle as number) <= 1_000_000)) {
    return badRequest("cycle must be a whole number of 1 or more");
  }
  const m = await cardOfCode(deps, body.code);
  if (m instanceof Response) return m;
  const r = await deps.rpc("reward_redeem", { p_membership_id: m.id, p_place_id: m.place_id, p_cycle: cycle, p_scanner_id: scannerIdOf(body.scanner_id) });
  const outcome = String(r.outcome);
  console.log("[service-reward-redeem]", JSON.stringify({ outcome, place_id: m.place_id }));
  if (outcome === "redeemed") deps.changed?.(m.id);
  if (outcome === "redeemed" || outcome === "already_given") return await answer(deps, m, r, outcome);
  if (outcome === "not_full") {
    return json({ ok: false, code: "not_full", error: "This card isn't full any more.", visits: Number(r.visits), visits_to_fill: Number(r.visits_to_fill), cycle: Number(r.cycle) }, 409);
  }
  if (outcome === "not_member") return GONE();
  throw new Error(`reward_redeem: unknown outcome ${outcome}`);
}

/** The 403 a guest gets for scanning their own card with their session on
 *  the call; null for anyone else, and for a call with no session. */
async function ownCardRefusal(req: Request, env: EFEnv, guestId: string): Promise<Response | null> {
  const token = bearerToken(req);
  if (isAnonymousBearer(token, req, env.anonKey)) return null;
  const user = await verifyBearer(token!, env);
  if (!user || user.is_anonymous || user.id !== guestId) return null;
  return json({ ok: false, code: "own_card", error: "The place scans your card. You can't scan your own." }, 403);
}

/** The staff doors against the database. Each door names its own limit, so a run of scans never blocks Given. */
export function scanDeps(
  fnName: string,
  limitKey: "reward_scans_per_card_hour" | "reward_gives_per_card_hour",
  ctx: { req: Request; env: EFEnv; admin: SupabaseClient },
): ScanDeps {
  const { req, env, admin } = ctx;
  return {
    secret: () => requireCardSecret(fnName),
    limit: (id) => callerLimitRefusal(admin, fnName, limitKey, limitSubjectId(id), { code: "card_scan_limit", error: "Too many scans. Nothing was counted. Wait a few minutes." }),
    readMembership: (id) => readMembership(admin, { id }),
    ownCard: (guestId) => ownCardRefusal(req, env, guestId),
    rewardsOn: async (placeId) => (await readRewardsGate(admin, placeId))?.on ?? null,
    readPlace: (placeId) => readRewardPlace(admin, placeId),
    readSettings: (placeId) => readRewardSettings(admin, placeId),
    readFirstName: (consumerId) => readGuestFirstName(admin, consumerId),
    rpc: (fn, args) => callRewardRpc(admin, fn, args),
    changed: (id) => passChanged({ fnName, env, admin }, { id }),
  };
}
