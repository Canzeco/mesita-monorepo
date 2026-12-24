// The card as consumer-reward-card-get answers it (docs/rewards/doors.md).
// The server works out `state`; the page only draws it.

export type CardState = "preview" | "active" | "full" | "left" | "left_full" | "place_off" | "paused";

export type Card = {
  state: CardState;
  can_rejoin: boolean;
  place: { id: string; name: string; photo: string | null };
  card: { visits_to_fill: number; reward_line: string | null; powered_by: boolean };
  picture: string | null;
  /** Which wallets a card can go in now. Absent from an older answer. */
  wallets?: { apple: boolean; google: boolean };
  member: { visits: number; visits_to_fill: number; cycle: number; full: boolean; url: string | null } | null;
};

/** What the page opens on, and what every later read answers. */
export type CardRead = { kind: "card"; card: Card } | { kind: "none" } | { kind: "failed" };
export type CardAnswer = { read: CardRead; signedIn: boolean };

/** What a scan did between two reads, said once. */
export type CardNews = "counted" | "full" | "given";

export function cardNews(before: Card, after: Card): CardNews | null {
  const a = before.member;
  const b = after.member;
  if (!a || !b) return null;
  if (b.cycle > a.cycle) return "given";
  if (b.cycle < a.cycle || b.visits <= a.visits) return null;
  return b.full ? "full" : "counted";
}

export const READ_FOR_MS = 10 * 60_000;
const FAST_FOR_MS = 2 * 60_000;
export const FAILS_TO_SAY = 3;

/** How long to wait before the next read, or null to stop. `last` is what the
 *  reads have seen happen: once today's visit landed on a card that is not
 *  full, nothing more can happen today. */
export function nextReadMs(s: { elapsed: number; fails: number; last: CardNews | null }): number | null {
  if (s.last === "counted" || s.last === "given" || s.elapsed >= READ_FOR_MS) return null;
  if (s.fails >= FAILS_TO_SAY) return 30_000;
  return s.elapsed < FAST_FOR_MS ? 5_000 : 15_000;
}
