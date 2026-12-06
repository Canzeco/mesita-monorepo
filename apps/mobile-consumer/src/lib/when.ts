import { guestTag } from "@/lib/i18n/date-tag";

// THE APP'S TWO CLOCKS, ONCE (MESITA-5992): how long ago, for the feed,
// a place's activity and Notifications; and a day with its time, for a
// ticket's lines.

/** "now", "5m", "2h", "3d", "1w": how long before `now` `iso` was. */
export function ago(iso: string, now: number = Date.now()): string {
  const mins = Math.floor(Math.max(0, now - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(mins) || mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return `${Math.floor(days / 7)}w`;
}

/** "Sat, Dec 5 · 7:30 PM", "sáb, 5 dic · 19:30": in the guest's language, in
 *  `timeZone` when given (else the phone's). Empty for no date or one that
 *  does not parse, never "Invalid Date". */
export function when(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const tag = guestTag();
  const zone = timeZone ? { timeZone } : {};
  const day = date.toLocaleDateString(tag, { weekday: "short", month: "short", day: "numeric", ...zone });
  const time = date.toLocaleTimeString(tag, { hour: "numeric", minute: "2-digit", ...zone });
  return `${day} · ${time}`;
}
