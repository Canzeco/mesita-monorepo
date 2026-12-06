// A CREDIT ENTRY PAGE'S HEADER NAMES ITS KIND (MESITA-4258, Pato: "call this
// shit Voucher … you are calling them credit and that's wrong in the header
// … call gifts gift"): read from the entry key in the URL ("voucher.<id>"),
// so the loading frame and the page say the same word. Visits and gift links
// have their own pages, already "Visit" and "Gift".

import { safeDecode } from "@/lib/safe-decode";

const TITLE: Record<string, string> = {
  voucher: "Voucher",
  prepay: "Voucher",
  bonus: "Voucher",
  cashback: "Cashback", // MESITA-4777 ("Back" before)
  // A paid story reward from before Stories left (MESITA-4766).
  story: "Instagram Story credit",
  gift_in: "Gift",
  gift_out: "Gift",
  gift_back: "Gift",
  reversal: "Refund",
  refund: "Refund",
};

/** The header for /me/tickets/credits/<placeId>/<kind>.<id>. */
export function creditEntryTitle(entryKey: string | undefined): string {
  const kind = safeDecode(entryKey ?? "").split(".")[0];
  return TITLE[kind] ?? "Credit";
}
