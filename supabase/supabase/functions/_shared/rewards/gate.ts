// Rewards is off for good (Pato, 2026-12-30), with no switch and no test
// places (MESITA-8177); MESITA-8169 deletes its code and tables in order.
// Until then these are its doors' shared answers. What still works is what a
// guest already holds: a full card's scan and Given, and leaving.

import { json } from "../core/http.ts";
import { cardCodeSecret } from "./card-code.ts";

/** Whether Rewards works, and whether a Premier place's card drops "Powered by". */
export type RewardsGate = { on: boolean; premierOn: boolean };
export const REWARDS: RewardsGate = { on: false, premierOn: true };

/** 404 not_available. `capability` is what installed builds read. */
export const rewardsOffRefusal = (): Response =>
  json({ ok: false, code: "not_available", capability: "rewards", error: "Rewards are not available right now." }, 404);

/** 503 try_again. */
export const tryAgainRefusal = (): Response => json({ ok: false, code: "try_again", error: "Couldn't check Rewards. Try again." }, 503);

/** For a door that starts something: refused while Rewards is off. */
export const openGate = (): RewardsGate | Response => REWARDS.on ? REWARDS : rewardsOffRefusal();

/** The key that signs card codes, or the 503 not_ready while Mesita has not
 *  set it. Logged by name, never by value. */
export function requireCardSecret(fnName: string, read?: (n: string) => string | undefined): string | Response {
  const secret = read ? cardCodeSecret(read) : cardCodeSecret();
  if (secret) return secret;
  const requestId = crypto.randomUUID();
  console.error(`[${fnName}]`, JSON.stringify({ request_id: requestId, error: "REWARD_CARD_SECRET is not set", see: "docs/rewards/doors.md, The card's code" }));
  return json({ ok: false, code: "not_ready", error: "Rewards isn't ready yet. Tell Mesita.", request_id: requestId }, 503);
}
