import { z } from "zod";

import { callBusiness, EdgeError } from "@/lib/edge";

import type { BusinessT } from "../access/words";
import type { MonitorPeriod } from "../monitor/period";

// REWARDS' reads and writes (web-business lib/rewards and lib/api/rewards,
// MESITA-7708): one place's visits card, its members, the sheet the place
// prints, and what happened on its cards (Activity › Rewards, MESITA-7750). The server enforces every rule; these only carry the answers.

/** How many visits may fill a card. The server refuses any other number. */
export const VISITS_TO_FILL = [5, 8, 10] as const;
export const REWARD_LINE_MAX = 60;

const settingsSchema = z.object({
  /** False until the place saves its card for the first time. */
  saved: z.boolean(),
  enabled: z.boolean(),
  visits_to_fill: z.number(),
  reward_line: z.string().nullable(),
  /** No control until a wallet is live; every save sends it back as read. */
  nearby_notice: z.boolean(),
  updated_at: z.string().nullable(),
});
export type RewardSettings = z.infer<typeof settingsSchema>;

const rewardsSchema = z.object({
  place: z.object({ id: z.string(), name: z.string(), photo: z.string().nullish().catch(null) }),
  settings: settingsSchema,
  stats: z.object({ members: z.number(), visits: z.number(), cards_filled: z.number(), rewards_given: z.number() }),
  card_url: z.string(),
});
export type Rewards = z.infer<typeof rewardsSchema>;

const membersSchema = z.object({
  members: z.array(
    z.object({
      id: z.string(),
      name: z.string().nullish().catch(null),
      visits: z.number(),
      visits_to_fill: z.number(),
      full: z.boolean(),
      /** A day in the place's own time, YYYY-MM-DD. */
      last_visit_day: z.string().nullish().catch(null),
    }),
  ),
  next_offset: z.number().nullable(),
});

const eventRow = z.object({
  id: z.number(),
  at: z.string(),
  name: z.string().nullish().catch(null),
  event: z.enum(["joined", "visit", "given"]),
  /** The card's count once it happened, and the number that filled it. */
  visits: z.number(),
  visits_to_fill: z.number(),
});
export type RewardEventRow = z.infer<typeof eventRow>;
const eventsSchema = z.object({ rows: z.array(eventRow), next: z.number().nullable(), total: z.number().nullable(), timezone: z.string() });

const sheetSchema = z.object({ file_name: z.string(), pdf: z.string(), card_url: z.string() });
export type RewardSheet = z.infer<typeof sheetSchema>;
export type SheetLanguage = "en" | "es";

export function getRewards(placeId: string, signal?: AbortSignal) {
  return callBusiness("business-rewards-get", { place_id: placeId }, rewardsSchema, { signal });
}

/** `next` carries the `updated_at` the draft was made over, null for a card
 *  never saved: a save over someone else's answers `stale` and writes nothing. */
export async function saveRewards(placeId: string, next: Omit<RewardSettings, "saved">): Promise<RewardSettings> {
  return (await callBusiness("business-rewards-save", { place_id: placeId, ...next }, z.object({ settings: settingsSchema }), { mutation: true })).settings;
}

export function listRewardMembers(placeId: string, offset: number, signal?: AbortSignal) {
  return callBusiness("business-rewards-members-list", { place_id: placeId, offset }, membersSchema, { signal });
}

export function listRewardEvents(placeId: string, before: number | null, period: MonitorPeriod | null) {
  return callBusiness("business-rewards-events-list", { place_id: placeId, ...(period ? { period } : {}), ...(before === null ? {} : { before }) }, eventsSchema);
}

export function getRewardSheet(placeId: string, language: SheetLanguage) {
  return callBusiness("business-rewards-sheet-get", { place_id: placeId, language }, sheetSchema);
}

const KNOWN = ["stale", "viewer_only", "bad_number", "bad_line", "line_too_long", "not_available"];

export function codeOf(err: unknown): string | null {
  return err instanceof EdgeError ? err.code : null;
}

/** A refusal in the owner's language, by the server's code. */
export function rewardsError(t: BusinessT, err: unknown): string {
  const code = codeOf(err);
  return t(`rewards.error.${code && KNOWN.includes(code) ? code : "try_again"}`);
}

// ── Notifications to the card's holders (MESITA-8067) ──────────────────────
// The web's lib/notices and lib/api/notices over business-notices-*: the
// server decides who may send, checks the words and keeps the weekly limit.

/** The most characters a notification holds. The server refuses more. */
export const NOTICE_MAX = 160;
/** As the server stores it: one line, single spaces. */
export const noticeText = (raw: string) => raw.replace(/\s+/g, " ").trim();
/** Characters as the server counts them. */
export const noticeLength = (raw: string) => [...noticeText(raw)].length;

const noticeRow = z.object({ id: z.string(), at: z.string(), body: z.string(), recipients: z.number() });
const noticesSchema = z.object({ rows: z.array(noticeRow), next: z.string().nullable(), timezone: z.string() });
const sentSchema = z.object({ id: z.string(), recipients: z.number(), at: z.string() });

export function listNotices(placeId: string, before: string | null, signal?: AbortSignal) {
  return callBusiness("business-notices-list", { place_id: placeId, ...(before ? { before } : {}) }, noticesSchema, { signal });
}

/** `id` is this press's own id: a second press of one Send sends once. */
export function sendNotice(placeId: string, id: string, body: string) {
  return callBusiness("business-notices-send", { place_id: placeId, id, body }, sentSchema);
}

const NOTICE_KNOWN = ["text_refused", "text_check_unavailable", "notice_limit", "no_holders", "off", "bad_text", "viewer_only", "not_available"];

/** A refusal in the owner's language, by the server's code. */
export function noticeError(t: BusinessT, err: unknown): string {
  const code = codeOf(err);
  return t(`rewards.notices.error.${code && NOTICE_KNOWN.includes(code) ? code : "try_again"}`);
}
