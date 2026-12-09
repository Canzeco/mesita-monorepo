import { moneyLabel } from "@mesita/place-profile/lib/money";

import type { GiftPreviewResult } from "@/lib/gift-preview";

// WHAT THE GIFT PAGE MAY SAY (MESITA-6439): one pure mapping from the preview
// to the page, so the money rule has one place to be tested. Nothing can be
// taken on the web: an open gift offers only the download page (/app), and
// every other state shows no amount that could be taken.
//
// The status words are the ticket catalog's, in English in every language
// (docs/tickets/gift.md): an open link is Sent, a claimed one Received, a
// taken-back one Taken back (MESITA-6455), with no amount and no Take.

export type GiftStatusWord = "Sent" | "Received" | "Taken back";

export type GiftView =
  | {
      state: "open" | "claimed";
      statusWord: "Sent" | "Received";
      /** "MX$100". A claimed gift's is drawn struck through. */
      amountLabel: string;
      /** The one place the button leads: the download page. */
      takeHref: "/app" | null;
      canTake: boolean;
    }
  | { state: "taken_back"; statusWord: "Taken back"; amountLabel: null; takeHref: null; canTake: false }
  | { state: "gone"; statusWord: null; amountLabel: null; takeHref: null; canTake: false }
  | { state: "error"; statusWord: null; amountLabel: null; takeHref: null; canTake: false };

/** The download page, the only place Take leads (no deferred deep link,
 *  Pato 2026-12-08: the friend opens the link again after installing). */
export const GIFT_TAKE_HREF = "/app";

export function giftView(preview: GiftPreviewResult | null | undefined): GiftView {
  const kind = preview?.kind;
  if (preview && (kind === "open" || kind === "claimed")) {
    const open = kind === "open";
    return {
      state: kind,
      statusWord: open ? "Sent" : "Received",
      amountLabel: moneyLabel(preview.amount_cents, preview.currency),
      takeHref: open ? GIFT_TAKE_HREF : null,
      canTake: open,
    };
  }
  if (kind === "taken_back") {
    return { state: "taken_back", statusWord: "Taken back", amountLabel: null, takeHref: null, canTake: false };
  }
  return {
    state: kind === "gone" ? ("gone" as const) : ("error" as const),
    statusWord: null,
    amountLabel: null,
    takeHref: null,
    canTake: false,
  };
}
