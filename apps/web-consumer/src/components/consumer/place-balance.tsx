"use client";

// THE GUEST'S CREDIT ON THE CARD (Pato, 2026-11-28, MESITA-5136: "left top
// corner for premier. right top corner for amount. Its just a small credit
// card with balance black background, white text"). A list card's photo
// wears, at its top-right, what the signed-in guest can spend at that place
// now: the Wallet's `spendable_cents` (what Wallet and Pay show), never a sum
// made here.
//
// ONE READ FOR EVERY CARD: consumer-web-get-wallet through the screen cache
// under WALLET_CACHE_KEY, the key Me and the Wallet pages already share, so
// a page of cards asks once (fetchCached dedupes) and a Wallet screen just
// visited paints at once. Not on consumer-web-list-catalog: that read is
// anonymous on purpose (MESITA-4208). A visitor who is not a member never
// asks; signed out or $0 shows nothing.

import { Wallet as WalletIcon } from "lucide-react";
import { BANNER_CELL } from "@/components/consumer/offer-button";
import { CARD_BUTTON_BOX } from "@/components/consumer/place-card";
import { apiGetWallet, money, WALLET_CACHE_KEY, type Wallet } from "@/lib/api/wallet";
import { useViewer } from "@/lib/identity-context";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { useCachedQuery } from "@/lib/use-cached-query";
import { cn } from "@/lib/utils";

/** A minute: a card's balance after a payment elsewhere catches up soon. */
const TTL = 60_000;

/** placeId → { cents, currency } for every place with spendable credit. */
export function usePlaceBalances(): Map<string, { cents: number; currency: string }> | null {
  const member = useViewer() === "member";
  const getSupabase = useLazyBrowserSupabase();
  const { data } = useCachedQuery<Wallet>(member ? WALLET_CACHE_KEY : null, () => apiGetWallet(getSupabase()), {
    ttl: TTL,
  });
  if (!member || !data) return null;
  const out = new Map<string, { cents: number; currency: string }>();
  for (const b of data.balances ?? []) {
    if (b.spendable_cents > 0) out.set(b.place_id, { cents: b.spendable_cents, currency: b.currency });
  }
  return out;
}

/** The black credit chip; nothing when the guest has no credit here.
 *  `size` "card": Home's photo, Premier's height and at most the other half
 *  of the row Premier starts. "thumb": Search's small square. */
export function PlaceBalanceChip({
  placeId,
  size = "card",
  className,
}: {
  placeId: string;
  size?: "card" | "thumb";
  className?: string;
}) {
  const balances = usePlaceBalances();
  const here = balances?.get(placeId);
  if (!here) return null;
  const label = money(here.cents, here.currency);
  return (
    <span
      className={cn(
        "pointer-events-none absolute z-10 flex items-center justify-center truncate rounded-lg bg-neutral-950 font-sans text-xs font-semibold text-white tabular-nums",
        size === "card"
          ? "top-2 right-2 h-8 max-w-[calc((100%-25px)/2)] px-2"
          : "top-1.5 right-1.5 h-6 max-w-[calc(100%-12px)] rounded-md px-1.5",
        className,
      )}
      data-card-balance
    >
      <span className="truncate">{label}</span>
    </span>
  );
}

/** CREDITS OVER PREPAY · PAY (Pato, 2026-11-28, MESITA-5140: "put credits
 *  on top of prepay and pay. one black thing symmetrical to reserve button.
 *  just a black box credits"). Home's photo: one black box the width of the
 *  offer row and Reserve's height (CARD_BUTTON_BOX), "Credits" left, the
 *  whole amount right, never cut. It replaces the top-right chip
 *  (MESITA-5136) on Home; Search's thumb keeps the chip. In the flow: the
 *  caller stacks it over the offers. Nothing when the guest has no credit. */
export function PlaceBalanceBox({ placeId, className }: { placeId: string; className?: string }) {
  const balances = usePlaceBalances();
  const here = balances?.get(placeId);
  if (!here) return null;
  const amount = money(here.cents, here.currency);
  // THE RESERVE BOX'S SIZE AND TYPE (Pato, 2026-11-28, MESITA-5144: "same
  // change and font size credits box than reserve box"): Reserve's own
  // classes (CARD_BUTTON_BOX, BANNER_CELL) and its icon-then-words layout,
  // black instead of red. A label, not a link: the photo opens the place.
  return (
    <span
      className={cn(CARD_BUTTON_BOX, BANNER_CELL, "pointer-events-none border border-neutral-300 bg-neutral-950 text-white tabular-nums", className)}
      aria-label={`Credits ${amount}`}
      data-card-balance
    >
      <WalletIcon className="h-4 w-4 shrink-0" aria-hidden />
      Credits {amount}
    </span>
  );
}
