// What the Limits page and Reservations' Limits share.

/** The limits edited on Settings › Reservations, so /limits does not list
 *  them (MESITA-7452). */
export const RESERVATION_LIMITS: readonly string[] = ["reservations_per_guest_month", "inbound_calls_per_caller_day"];

/** 3600 → "1 hour", 86400 → "1 day", 2592000 → "30 days". */
export function windowLabel(seconds: number | null): string {
  if (seconds == null) return "—";
  const units: [number, string][] = [
    [86_400, "day"],
    [3_600, "hour"],
    [60, "minute"],
  ];
  for (const [size, unit] of units) {
    if (seconds % size === 0) {
      const n = seconds / size;
      return `${n} ${unit}${n === 1 ? "" : "s"}`;
    }
  }
  return `${seconds} seconds`;
}
