// Activity › Rewards (MESITA-7750): one row per thing that happened on a
// guest's visits card, and its columns, one definition for the screen and the
// CSV. Client-safe.
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { isoLocal, when } from "@/lib/monitor";
import type { Column } from "@/lib/monitor-columns";
import { word } from "@/i18n/word";

export type RewardEventRow = {
  id: number;
  at: string;
  /** First name and one initial, what the card's sign-up promises the guest. */
  name: string | null;
  event: "joined" | "visit" | "given";
  /** The card's count once it happened, and the number that filled it. */
  visits: number;
  visits_to_fill: number;
};

export type RewardEventsPage = { rows: RewardEventRow[]; next: number | null; total: number | null; timezone: string };

const TONE: Record<RewardEventRow["event"], StatusColor> = { joined: "blue", visit: "grey", given: "green" };

export const rewardEventGuest = (r: RewardEventRow): string => r.name ?? word("common.label.guest");

export const REWARD_EVENT_COLUMNS: Column<RewardEventRow>[] = [
  { id: "when", get label() { return word("monitor.label.when"); }, phone: "sub", text: (r, tz, lng) => when(r.at, tz, lng), csv: (r, tz) => isoLocal(r.at, tz) },
  { get label() { return word("rewards.label.visits"); }, numeric: true, phone: "main", text: (r) => word("rewards.short", { n: r.visits, total: r.visits_to_fill }) },
  { id: "status", get label() { return word("rewards.label.event"); }, text: (r) => word(`rewards.event.${r.event}`), tone: (r) => TONE[r.event] },
];
