// Two words Monitor's lists share (MESITA-4487, MESITA-4538): a voucher's
// product name and the log clock. No status word lives here: every ticket's
// status is the catalog's (packages/place-profile/src/lib/ticket-catalog.ts,
// read by lib/monitor.ts; MESITA-5642 removed this file's own visit, voucher
// and gift word maps). Money formatting stays with the caller.

import { when } from "@/lib/monitor";
import { word } from "@/i18n/word";

const VOUCHER: Record<string, string> = {
  get voucher_200() { return word("common.label.smallVoucher"); },
  get voucher_1000() { return word("common.label.mediumVoucher"); },
  get voucher_5000() { return word("common.label.bigVoucher"); },
  // Welcome is gone for the MVP (MESITA-6212); old sales still carry its name.
  get voucher_welcome() { return word("common.label.welcomeVoucher"); },
};

/** The product name of a voucher code; "Voucher" for one off the list. */
export function voucherName(code: string | null): string {
  if (!code) return word("common.label.voucher");
  return VOUCHER[code] ?? word("common.label.voucher");
}

/** The log clock, the place's: Monitor's one clock, the same words Views
 *  uses ("21 Nov, 14:32", MESITA-6038). */
export function ticketWhen(iso: string, timezone: string, lng?: string | null): string {
  return when(iso, timezone, lng);
}
