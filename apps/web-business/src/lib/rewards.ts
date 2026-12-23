// Rewards, the visits card (MESITA-7708): the shapes the business-rewards-*
// functions answer, and the few rules the page needs. Client-safe.

import type { TFunction } from "i18next";

/** How many visits may fill a card. The server refuses any other number. */
export const VISITS_TO_FILL = [5, 8, 10] as const;
export const REWARD_LINE_MAX = 60;

export type RewardSettings = {
  /** False until the place saves its card for the first time. */
  saved: boolean;
  enabled: boolean;
  visits_to_fill: number;
  reward_line: string | null;
  /** No control until a wallet is live; every save sends it back as read. */
  nearby_notice: boolean;
  updated_at: string | null;
};

export type Rewards = {
  place: { id: string; name: string; photo: string | null };
  settings: RewardSettings;
  stats: { members: number; visits: number; cards_filled: number; rewards_given: number };
  card_url: string;
  powered_by: boolean;
};

export type RewardMember = {
  id: string;
  name: string | null;
  visits: number;
  visits_to_fill: number;
  full: boolean;
  /** A day in the place's own time, YYYY-MM-DD. */
  last_visit_day: string | null;
};
export type RewardMembers = { members: RewardMember[]; next_offset: number | null };

export type SheetLanguage = "en" | "es";
export type RewardSheet = { file_name: string; pdf: string; svg: string; card_url: string };

const KNOWN = ["stale", "viewer_only", "bad_number", "bad_line", "line_too_long", "not_available"] as const;

/** A refusal in the owner's language, by the server's code. */
export function rewardsError(t: TFunction, code: string | null | undefined): string {
  return t(`rewards.error.${KNOWN.find((k) => k === code) ?? "try_again"}`);
}
