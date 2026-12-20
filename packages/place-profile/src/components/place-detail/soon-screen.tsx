/// <reference types="next/image-types/global" />
"use client";

import Image from "next/image";

import { usePlaceProfileT } from "../../i18n";
import { cn } from "../../lib/cn";
import { PLACE_SCREEN_TITLE_CLASS } from "../../lib/ui";
import drawing from "./smart-menu.svg";

// The Menu tab: one drawing, "Smart Menu" and one short line (Pato,
// MESITA-7429: an icon alone was "mediocre", a generated photo "AI slop",
// "use emojis or illustrations"; MESITA-7418: no rows, no tag). The drawing
// is an open menu whose dishes are the families' pictures (Fluent Emoji
// Flat), the same ones Home's chips wear.
// ABOUT MESITA, NEVER THE PLACE (Pato, MESITA-3415): what Mesita will launch,
// never that this place has no menu. "Smart Menu" stays English, a product
// name. The phone's MenuTab (menu-panel.tsx) is the same screen.
export function SoonScreen() {
  const t = usePlaceProfileT();
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <Image src={drawing} alt="" width={240} height={172} className="h-[172px] w-[240px]" />
      <h3 className={cn(PLACE_SCREEN_TITLE_CLASS, "mt-5")}>{t("wordSmartMenu")}</h3>
      <p className="text-muted-foreground mt-ds-xs max-w-[30ch] text-ds-subhead leading-relaxed">
        {t("smartMenu")}
      </p>
    </div>
  );
}
