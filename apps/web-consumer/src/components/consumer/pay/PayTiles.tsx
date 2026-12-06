import { BadgePercent, QrCode, type LucideIcon } from "lucide-react";
import { type PayModal } from "./pay-sections";

// The Wallet's two tiles and its one word size, shared by the page and its
// loading frame (MESITA-5317: the frame draws the real tiles, so nothing
// grows or changes colour when the page lands). Moved out of PayPage.
// Server-safe data only: the Tile itself reads useT(), a client hook, so it
// lives in PayTile.tsx under "use client" (MESITA-5424: rendered here, the
// server loading frames crashed every Pay and Wallet address).

export const TILES: Record<PayModal, { word: string; icon: LucideIcon; ink: string }> = {
  // "Prepay" (MESITA-5145: every entry point starts with Prepay or Pay Bill).
  // "Prepay Credits" (Pato, 2026-11-29, MESITA-5177: "name it Prepay
  // Credits and Pay Bill. keep those names").
  // BUY CREDITS ON THE PAY PAGE ONLY (Pato, 2026-11-29, MESITA-5224: "buy
  // credits WILL only be used in the pay page, in home and in map ... we
  // leave Prepay"): the tile and its page; "Prepay Credits" before.
  // OFFERS (Pato, 2026-12-06, MESITA-6212: "called offers and a discount
  // icon … something easier to understand"): the cards' word, the discount
  // mark.
  // BUY CREDITS AND PAY BILL, NOTHING ELSE (Pato, 2026-12-06, MESITA-6216:
  // "it must say: Buy Credits and Pay Bill, not other things"): "Offers" and
  // both lines under the words are gone; the discount mark stays.
  prepay: { word: "Buy Credits", icon: BadgePercent, ink: "bg-neutral-950 text-white" },
  pay: { word: "Pay Bill", icon: QrCode, ink: "bg-neutral-950 text-white" },
};

/** ONE LETTER SIZE for the three words (Pato, 2026-11-24,
 *  MESITA-4855: "prepay and pay and credits must be all same size"). */
export const MARK_WORD = "text-base leading-tight font-semibold max-[374px]:text-sm min-[430px]:text-lg";
