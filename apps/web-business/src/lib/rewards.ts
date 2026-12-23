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

/** The number and the reward as typed. */
export type RewardDraft = { visits: number; line: string };
export const draftOf = (s: RewardSettings): RewardDraft => ({ visits: s.visits_to_fill, line: s.reward_line ?? "" });
/** As the server stores it: trimmed, single spaces, nothing for empty. */
export const lineOf = (line: string) => line.trim().replace(/\s+/g, " ") || null;
/** A draft made over `was`, moved onto `now`: only what was typed stays. */
export const rebase = (d: RewardDraft, was: RewardSettings, now: RewardSettings): RewardDraft => ({
  visits: d.visits !== was.visits_to_fill ? d.visits : now.visits_to_fill,
  line: lineOf(d.line) !== was.reward_line ? d.line : (now.reward_line ?? ""),
});

// The settings this tab last saved or read, per place. Browser Back restores a
// page with the answer it was first drawn from, so the page starts from the
// later of the two. Written only from the browser.
const latest = new Map<string, RewardSettings>();
export const keepSettings = (placeId: string, s: RewardSettings) => void latest.set(placeId, s);
export function latestSettings(placeId: string, read: RewardSettings): RewardSettings {
  const kept = latest.get(placeId);
  return kept && Date.parse(kept.updated_at ?? "") > (Date.parse(read.updated_at ?? "") || 0) ? kept : read;
}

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
