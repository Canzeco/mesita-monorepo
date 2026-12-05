// Two words Monitor's lists share (MESITA-4487, MESITA-4538): a voucher's
// product name and the log clock. No status word lives here: every ticket's
// status is the catalog's (packages/place-profile/src/lib/ticket-catalog.ts,
// read by lib/monitor.ts; MESITA-5642 removed this file's own visit, voucher
// and gift word maps). Money formatting stays with the caller.

import { dateLocale } from "@/i18n/date-locale";

const VOUCHER: Record<string, string> = {
  voucher_200: "Small Voucher",
  voucher_1000: "Medium Voucher",
  voucher_5000: "Big Voucher",
  voucher_welcome: "Welcome Voucher",
};

/** The product name of a voucher code; "Voucher" for one off the list. */
export function voucherName(code: string | null): string {
  if (!code) return "Voucher";
  return VOUCHER[code] ?? "Voucher";
}

/** The log clock, the place's, the same words Views uses. */
export function ticketWhen(iso: string, timezone: string, lng?: string | null): string {
  return new Date(iso).toLocaleString(dateLocale(lng), {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  });
}
