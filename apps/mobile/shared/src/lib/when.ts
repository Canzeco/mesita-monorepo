// HOW LONG AGO, ONCE (MESITA-5992): for the feed, a place's activity and
// Notifications.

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
