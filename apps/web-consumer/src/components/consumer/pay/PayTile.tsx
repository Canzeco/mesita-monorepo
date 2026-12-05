"use client";

import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { PAY_FILL, PAY_TILE, type PayModal } from "./pay-sections";
import { MARK_WORD, TILES } from "./PayTiles";

/** A tile, always in its own colour (MESITA-4842): its name, then what it
 *  gets you, one line (Pato, MESITA-4869). */
export function Tile({ id, line: own, onClick }: { id: PayModal; line?: string; onClick?: () => void }) {
  const t = useT();
  const { word: fallbackWord, line, icon: Icon, ink } = TILES[id];
  // MESITA-5148: "Pay Bill" is the first label this reads through the
  // catalog; "Buy Credits" (the prepay tile's word) is unchanged for now.
  const word = id === "pay" ? t("pay.payBill") : fallbackWord;
  // No onClick: the loading frame's tile (MESITA-5317), the same box, inert.
  const Box = onClick ? "button" : "span";
  return (
    <Box {...(onClick ? { type: "button" as const, onClick } : { "aria-hidden": true })} className={cn(PAY_TILE, PAY_FILL[id])} data-pay-tile={id}>
      {/* THE MARK, EVEN BIGGER (Pato, 2026-11-29, MESITA-5190: "black
          buttons must be even bigger"): the biggest that fits the square with the
          words under it (MESITA-5191), 112px, its glyph 56px; 144/72 in the
          5:8 tile, 80/40 under MESITA-5188. Under 375px wide 80/40. */}
      {/* A BIT SMALLER (Pato, 2026-11-29, MESITA-5207: "make circles a bit
          smaller ... just a bit. minimum"): 96px, its glyph 48px; 112/56
          under MESITA-5191. */}
      <span className={cn("flex h-24 w-24 shrink-0 items-center justify-center rounded-full max-[374px]:h-20 max-[374px]:w-20", ink)} aria-hidden>
        <Icon className="h-12 w-12 max-[374px]:h-10 max-[374px]:w-10" strokeWidth={2.25} />
      </span>
      <span className="flex flex-col items-center gap-0.5 text-center">
        <span className={MARK_WORD}>{word}</span>
        {/* BIGGER (Pato, 2026-11-29, MESITA-5224: "make the subtitles bigger"):
            14px, 16 from 430px wide; 13 (type-body) before. */}
        <span className="text-sm leading-none whitespace-nowrap max-[374px]:text-xs min-[430px]:text-base">{own ?? t(`pay.tile.${id}`, { defaultValue: line })}</span>
      </span>
    </Box>
  );
}
