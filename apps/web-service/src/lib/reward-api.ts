// The staff's calls for a guest's Rewards card (docs/rewards/doors.md). The
// scan itself counts the visit, and Given closes the card the scan showed.
// Every rule is the server's: a repeat never counts or gives twice.

import { post } from "./visit-api";

const OUTCOMES = ["counted", "filled", "already_today", "full", "paused", "redeemed", "already_given"] as const;
export type RewardOutcome = (typeof OUTCOMES)[number];

/** The card as it stands after the call. */
export type RewardCard = {
  outcome: RewardOutcome;
  place: { name: string | null };
  guest: { first_name: string | null };
  visits: number;
  visits_to_fill: number;
  cycle: number;
  reward_line: string | null;
  /** already_given only: when the other phone gave it. */
  given_at?: string;
};

/** `offline`: no answer came. `failed`: an answer this page can't use. */
export type RewardAnswer = { kind: "card"; card: RewardCard } | { kind: "refused"; code: string; error: string } | { kind: "offline" } | { kind: "failed" };

const KEY = "mesita_scanner_id";
let memoryId: string | null = null;

/** This browser's random number, sent with both calls. It lets the same phone
 *  ask again after a lost answer. Kept in page memory where storage is
 *  blocked. */
export function scannerId(): string {
  if (memoryId) return memoryId;
  try {
    memoryId = window.localStorage.getItem(KEY);
    if (!memoryId) {
      memoryId = crypto.randomUUID();
      window.localStorage.setItem(KEY, memoryId);
    }
  } catch {
    memoryId ??= crypto.randomUUID();
  }
  return memoryId;
}

async function ask(name: string, body: Record<string, unknown>): Promise<RewardAnswer> {
  const { res, data } = await post(name, { ...body, scanner_id: scannerId() });
  if (res === null) return { kind: "offline" };
  if (data?.ok === true && OUTCOMES.includes(data.outcome as RewardOutcome)) return { kind: "card", card: data as unknown as RewardCard };
  if (data?.ok === false && typeof data.code === "string") return { kind: "refused", code: data.code, error: String(data.error ?? "") };
  return { kind: "failed" };
}

/** Opening a card counts today's visit. */
export function scanCard(code: string): Promise<RewardAnswer> {
  return ask("service-reward-scan", { code });
}

/** The reward was handed over, for the card (`cycle`) the scan showed. */
export function giveReward(code: string, cycle: number): Promise<RewardAnswer> {
  return ask("service-reward-redeem", { code, cycle });
}
