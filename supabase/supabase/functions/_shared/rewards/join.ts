// Taking a place's visits card (MESITA-7703), for its two doors:
// consumer-reward-join, and consumer-my-place-add, which also adds the credits
// card (MESITA-8062). One order, held here:
//
//   the switch      Rewards is on at the place, read strictly
//   the test guest  holds no card: it would count in a place's Members
//   the key         a card nobody can sign must not be joined
//   the profile     a first name and a year of birth
//   the write       reward_join, the only one
//
// checkJoin is everything before the write; writeJoin is the write and the
// card as its guest sees it.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { EFEnv } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { openGate, requireCardSecret } from "./gate.ts";
import { readJoinProfile } from "./guests.ts";
import { passChanged } from "./pass-notify.ts";
import { callRewardRpc, memberView, profileMissing, readMembership } from "./rewards.ts";

export type JoinCtx = { fnName: string; env: EFEnv; admin: SupabaseClient };

const noCard = () => json({ ok: false, code: "no_card", error: "This place has no card right now." }, 404);

/** 409: joining needs these of the guest's profile. */
export const profileNeeded = (missing: string[]) =>
  json({ ok: false, code: "profile_needed", error: "Tell us a little about you first", missing }, 409);

/** Whether this guest may take the card: the key that signs it, or the refusal. Writes nothing. */
export async function checkJoin(ctx: JoinCtx, input: { placeId: string; userId: string; testGuest: boolean }): Promise<string | Response> {
  const { admin } = ctx;
  const gate = await openGate(admin, input.placeId);
  if (gate instanceof Response) return gate;
  if (input.testGuest) return noCard();
  const secret = requireCardSecret(ctx.fnName);
  if (secret instanceof Response) return secret;
  const missing = profileMissing(await readJoinProfile(admin, input.userId));
  return missing.length ? profileNeeded(missing) : secret;
}

export type Joined = { outcome: "joined" | "rejoined" | "already"; member: Awaited<ReturnType<typeof memberView>> };

/** Takes the card, after checkJoin answered its key: the card, or the refusal. A failed call throws. */
export async function writeJoin(ctx: JoinCtx, secret: string, input: { placeId: string; userId: string }): Promise<Joined | Response> {
  const { admin, env, fnName } = ctx;
  const r = await callRewardRpc(admin, "reward_join", { p_place_id: input.placeId, p_consumer_id: input.userId });
  const outcome = String(r.outcome);
  console.log(`[${fnName}]`, JSON.stringify({ outcome, place_id: input.placeId }));
  if (outcome === "off") return noCard();
  if (outcome === "no_guest") return profileNeeded(["first_name", "birth_year"]);
  const m = await readMembership(admin, { placeId: input.placeId, consumerId: input.userId });
  if (!m) throw new Error("reward_join: no card after joining");
  // A card that came back may still be in a wallet, as a left one.
  if (outcome === "rejoined") passChanged({ fnName, env, admin }, { id: m.id });
  return { outcome: outcome as Joined["outcome"], member: await memberView(secret, m) };
}
