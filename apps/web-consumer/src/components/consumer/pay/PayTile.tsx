"use client";

import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { PAY_FILL, PAY_TILE, type PayModal } from "./pay-sections";
import { MARK_WORD, TILES } from "./PayTiles";

/** A tile, always in its own colour (MESITA-4842): a square, its mark on
 *  top, its name under it and nothing else (Pato, 2026-12-06, MESITA-6216:
 *  "squares", "Buy Credits and Pay Bill, not other things"). The mark is
 *  96px, its glyph 48px (MESITA-5207); 80/40 under 375px wide. */
export function Tile({ id, onClick }: { id: PayModal; onClick?: () => void }) {
  const t = useT();
  const { word: fallbackWord, icon: Icon, ink } = TILES[id];
  // MESITA-5148: "Pay Bill" reads through the catalog; "Buy Credits" is one
  // English word everywhere.
  const word = id === "pay" ? t("pay.payBill") : fallbackWord;
  // No onClick: the loading frame's tile (MESITA-5317), the same box, inert.
  const Box = onClick ? "button" : "span";
  return (
    <Box {...(onClick ? { type: "button" as const, onClick } : { "aria-hidden": true })} className={cn(PAY_TILE, PAY_FILL[id])} data-pay-tile={id}>
      <span className={cn("flex h-24 w-24 shrink-0 items-center justify-center rounded-full max-[374px]:h-20 max-[374px]:w-20", ink)} aria-hidden>
        <Icon className="h-12 w-12 max-[374px]:h-10 max-[374px]:w-10" strokeWidth={2.25} />
      </span>
      <span className={MARK_WORD}>{word}</span>
    </Box>
  );
}
