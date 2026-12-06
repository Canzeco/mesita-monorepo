"use client";

import { useEffect, useState } from "react";
import { Zap } from "lucide-react";

import { apiGetPlaceCreatePricing } from "@/lib/api/place-create";
import { placeCreatePrice } from "@/lib/place-create";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

// ADD A PLACE IS THE CAROUSEL'S FIRST CARD (Pato, MESITA-2886: "the normal
// horizontal carousel but if you scroll to the left, you see a box to add a
// new place"). Page 0; the carousel rests on place #1, so it waits off-screen
// to the left. A tap opens AddPlaceSheet (MESITA-2902): a Google search
// whose row adds the place (the paid add, MESITA-5180); its button reads Add.
//
// A CENTRED, FAST CARD WITH A REAL BUTTON (Pato, MESITA-2904: "it must be all
// centered … add a new place in less than 10 seconds … the only thing that
// must remain the same is the size of the box"; MESITA-2905: "must have
// something that looks as a button and must be centered"). RailCard's
// height and the page's width, an ink fill; a centred headline, a line, and
// a white pill button with a bolt. The whole card is the tap target.
//
// ALWAYS A PLACE CARD'S SIZE (Pato, MESITA-5292: "the add new place must
// always be same size, even when no places"). It fills its box: beside
// place cards that is their height (MESITA-5177); in an empty area
// SearchRailOverlay sizes the box with a hidden RailCardSkeleton. It had its
// own 13:6 there and stood ~50px taller.
//
// THE PRICE ON THE CARD (MESITA-6041): while adding costs one, the line says
// it, as Add a place's own line does (findLinePrice), and keeps the
// 10-second promise (MESITA-2904). The server's price, read once a few
// minutes; a read that fails or says free keeps the plain line.

const PRICE_FOR_MS = 5 * 60_000;
let priceRead: { at: number; label: Promise<string | null> } | null = null;

/** The add price as the guest reads it ("US$1"), or null when adding is
 *  free or the price can't be read. */
function useAddPrice(): string | null {
  const supabase = useBrowserSupabase();
  const [price, setPrice] = useState<string | null>(null);
  useEffect(() => {
    if (!priceRead || Date.now() - priceRead.at > PRICE_FOR_MS) {
      const read = {
        at: Date.now(),
        label: apiGetPlaceCreatePricing(supabase).then((p) =>
          p?.paid ? placeCreatePrice(p.price_cents) : null,
        ),
      };
      priceRead = read;
      // Only a price is kept: a null (signed out, a failed read, free) is
      // read again on the next mount, so a guest who signs in sees it.
      void read.label.then((label) => {
        if (label === null && priceRead === read) priceRead = null;
      });
    }
    let live = true;
    void priceRead.label.then((label) => {
      if (live) setPrice(label);
    });
    return () => {
      live = false;
    };
  }, [supabase]);
  return price;
}

export function AddPlaceButton({
  onAdd,
  empty = false,
  filterLabel = null,
}: {
  onAdd: () => void;
  /** No places in this area: the line says so. */
  empty?: boolean;
  /** The family the guest filtered by, named when empty (Pato, 2026-11-22,
   *  MESITA-4685: "maybe they wrongly selected a filter and that's why there
   *  is nothing"). */
  filterLabel?: string | null;
}) {
  const t = useT();
  const price = useAddPrice();
  const line = price
    ? empty && filterLabel
      ? t("search.add.nothingForPrice", { family: filterLabel, price })
      : empty
      ? t("search.add.nothingPrice", { price })
      : t("search.add.notYetPrice", { price })
    : empty && filterLabel
    ? t("search.add.nothingFor", { family: filterLabel })
    : empty
    ? t("search.add.nothing")
    : t("search.add.notYet");
  return (
    <button
      type="button"
      onClick={onAdd}
      className={cn(
        "group h-full min-h-0 py-3 bg-foreground text-paper shadow-elev focus-visible:ring-primary flex w-full flex-col items-center justify-center gap-1 rounded-2xl px-5 text-center transition outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
      )}
      data-search-add-button
    >
      <span className="font-sans text-base leading-5 font-semibold tracking-tight">
        Add a new place to Mesita
      </span>
      <span className="text-paper/70 text-sm leading-5">
        {line}
      </span>
      <span
        className="bg-paper text-foreground mt-2 flex h-9 items-center gap-1.5 rounded-full px-5 text-sm font-semibold transition group-active:scale-[0.96]"
        data-search-add-cta
      >
        <Zap aria-hidden className="h-4 w-4 fill-current" strokeWidth={2} />
        Add a place
      </span>
    </button>
  );
}
