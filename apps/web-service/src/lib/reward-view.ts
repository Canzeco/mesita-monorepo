// What the staff read for each answer of a card's doors: the box, the mark,
// the words (keys of the catalogs' `reward`) and the one button.

import type { RewardAnswer } from "./reward-api";

export type RewardView = {
  /** ink: it happened. fill: nothing to do. pink: a full card. plain: a failure. */
  box: "ink" | "fill" | "pink" | "plain";
  /** The catalogs' `reward.<words>.title` and, when it has one, `.line`. */
  words: string;
  /** Show N of M: not on a card that was just given, which is a new one. */
  count: boolean;
  button: "given" | "again" | null;
};

const view = (box: RewardView["box"], words: string, count = false, button: RewardView["button"] = null): RewardView => ({ box, words, count, button });

const CARD: Record<string, RewardView> = {
  counted: view("ink", "counted", true),
  already_today: view("fill", "today", true),
  filled: view("pink", "full", true, "given"),
  full: view("pink", "full", true, "given"),
  paused: view("fill", "paused"),
  redeemed: view("ink", "given"),
  already_given: view("fill", "alreadyGiven"),
};

const REFUSED: Record<string, RewardView> = {
  card_left: view("fill", "left"),
  card_off: view("fill", "off"),
  not_full: view("plain", "scanAgain"),
  not_available: view("fill", "paused"),
  card_gone: view("plain", "gone"),
  bad_request: view("plain", "scanAgain"),
  card_scan_limit: view("plain", "tooMany"),
  not_ready: view("plain", "notReady"),
  try_again: view("plain", "failed", false, "again"),
};

/** Null: a refusal this build has no words for, read as the server's own. */
export function rewardView(a: RewardAnswer): RewardView | null {
  // An empty card already seen today: the reward was given today.
  if (a.kind === "card" && a.card.outcome === "already_today" && a.card.visits === 0) return view("fill", "givenToday");
  if (a.kind === "card") return CARD[a.card.outcome];
  if (a.kind === "refused") return Object.hasOwn(REFUSED, a.code) ? REFUSED[a.code] : null;
  return view("plain", a.kind === "offline" ? "offline" : "failed", false, "again");
}
