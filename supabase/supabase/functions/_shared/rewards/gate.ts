// Whether Rewards is on at a place, and the refusals its doors share
// (MESITA-7731).
//
// Rewards works at a place when the switch on Admin › Capabilities is on, or
// when the place is on the list of test places beside it (rewardsOn, the one
// reader). A door reads both in one read and strictly: a read that failed is
// a retryable 503, never "Rewards is off", so a database fault never tells
// staff that their card stopped working.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { capabilityOffBody, readSwitches, rewardsOn } from "../core/capabilities.ts";
import { json } from "../core/http.ts";
import { cardCodeSecret } from "./card-code.ts";

/** What the switches say for one place. */
export type RewardsGate = { on: boolean; premierOn: boolean };

/** Null when the switches could not be read. */
export async function readRewardsGate(admin: SupabaseClient, placeId: string): Promise<RewardsGate | null> {
  const s = await readSwitches(admin);
  return s ? { on: rewardsOn(s, placeId), premierOn: s.capabilities.premier } : null;
}

/** 404 not_available: Rewards is off at this place. */
export const rewardsOffRefusal = (): Response => json(capabilityOffBody("rewards"), 404);

/** 503 try_again: the switches could not be read. */
export const tryAgainRefusal = (): Response => json({ ok: false, code: "try_again", error: "Couldn't check Rewards. Try again." }, 503);

/** For a door that starts something: the gate at a place where Rewards is on, else the refusal. */
export async function openGate(admin: SupabaseClient, placeId: string): Promise<RewardsGate | Response> {
  const gate = await readRewardsGate(admin, placeId);
  if (!gate) return tryAgainRefusal();
  return gate.on ? gate : rewardsOffRefusal();
}

/** The key that signs card codes, or the 503 not_ready while Mesita has not
 *  set it. Logged by name, never by value. */
export function requireCardSecret(fnName: string, read?: (n: string) => string | undefined): string | Response {
  const secret = read ? cardCodeSecret(read) : cardCodeSecret();
  if (secret) return secret;
  const requestId = crypto.randomUUID();
  console.error(`[${fnName}]`, JSON.stringify({ request_id: requestId, error: "REWARD_CARD_SECRET is not set", see: "docs/rewards/doors.md, The card's code" }));
  return json({ ok: false, code: "not_ready", error: "Rewards isn't ready yet. Tell Mesita.", request_id: requestId }, 503);
}
