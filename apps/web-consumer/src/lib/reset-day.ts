// The 1st of next month in Mexico City, as "Dec 1": when the monthly
// reservation cap resets. The server counts by the same zone's calendar
// month (supabase _shared/core/local-time.ts DEFAULT_ZONE, reservationsThisMonth).
// Moved from PlanModal (MESITA-4393) so the reserve flow says the same date.
// `locale` writes it in the guest's language ("1 dic", MESITA-5819); English
// by default.
export function resetDay(now = new Date(), locale = "en"): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "numeric",
  }).formatToParts(now);
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const m = Number(parts.find((p) => p.type === "month")?.value);
  return new Date(Date.UTC(y, m, 1, 12)).toLocaleDateString(locale === "en" ? "en-US" : locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
