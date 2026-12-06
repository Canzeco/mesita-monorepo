"use client";

import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { PAY_FILL, PAY_TILE, type PayModal } from "./pay-sections";
import { MARK_WORD, TILES } from "./PayTiles";

/** A tile, always in its own colour (MESITA-4842): its mark at the left,
 *  then its name over what it gets you, one line (Pato, MESITA-4869).
 *  WIDE, NOT SQUARE (Pato, 2026-12-06, MESITA-6212: "redesign pay page"):
 *  a 56px mark beside the words; a 96px mark over them before. */
export function Tile({ id, line: own, onClick }: { id: PayModal; line?: string; onClick?: () => void }) {
  const t = useT();
  const { word: fallbackWord, line, icon: Icon, ink } = TILES[id];
  // MESITA-5148: "Pay Bill" reads through the catalog; "Offers" is one
  // English word everywhere, as on the place cards.
  const word = id === "pay" ? t("pay.payBill") : fallbackWord;
  // No onClick: the loading frame's tile (MESITA-5317), the same box, inert.
  const Box = onClick ? "button" : "span";
  return (
    <Box {...(onClick ? { type: "button" as const, onClick } : { "aria-hidden": true })} className={cn(PAY_TILE, PAY_FILL[id])} data-pay-tile={id}>
      <span className={cn("flex h-14 w-14 shrink-0 items-center justify-center rounded-full max-[374px]:h-11 max-[374px]:w-11", ink)} aria-hidden>
        <Icon className="h-7 w-7 max-[374px]:h-6 max-[374px]:w-6" strokeWidth={2.25} />
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className={cn(MARK_WORD, "truncate")}>{word}</span>
        <span className="text-sm leading-tight max-[374px]:text-xs">{own ?? t(`pay.tile.${id}`, { defaultValue: line })}</span>
      </span>
    </Box>
  );
}
