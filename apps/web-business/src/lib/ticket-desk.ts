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
  // MESITA-7718: the Special keys read the plain word until Business has
  // their own (what any key off this list already read).
  get special_small() { return word("common.label.voucher"); },
  get special_big() { return word("common.label.voucher"); },
};

/** A voucher row's kind as the server names it (MESITA-7726): `voucher_kind`
 *  on a Vouchers row, sent only while the Special gate is on. Null for any
 *  other answer, and the row then reads as it always did. */
export type VoucherKind = "standard" | "special" | "bid";
export function voucherKind(v: unknown): VoucherKind | null {
  return v === "standard" || v === "special" || v === "bid" ? v : null;
}

const BY_KIND: Record<string, string> = {
  get voucher_200() { return word("monitor.label.voucherStandardSmall"); },
  get voucher_1000() { return word("monitor.label.voucherStandardMedium"); },
  get voucher_5000() { return word("monitor.label.voucherStandardBig"); },
  get special_small() { return word("monitor.label.voucherSpecialSmall"); },
  get special_big() { return word("monitor.label.voucherSpecialBig"); },
};
const KIND_WORD: Record<VoucherKind, string> = {
  get standard() { return word("monitor.label.voucherStandard"); },
  get special() { return word("monitor.label.voucherSpecial"); },
  get bid() { return word("monitor.label.voucherBid"); },
};

/** The product name of a voucher code; "Voucher" for one off the list.
 *  With the row's kind (MESITA-7726) the name says it: "Standard · Small",
 *  "Special · Big", "Bid". */
export function voucherName(code: string | null, kind: VoucherKind | null = null): string {
  if (kind) return kind === "bid" ? KIND_WORD.bid : ((code && BY_KIND[code]) || KIND_WORD[kind]);
  if (!code) return word("common.label.voucher");
  return VOUCHER[code] ?? word("common.label.voucher");
}

/** The log clock, the place's: Monitor's one clock, the same words Views
 *  uses ("21 Nov, 14:32", MESITA-6038). */
export function ticketWhen(iso: string, timezone: string, lng?: string | null): string {
  return when(iso, timezone, lng);
}
