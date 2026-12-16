"use client";

import { BookOpen } from "lucide-react";

import { usePlaceProfileT } from "../../i18n";
import { PLACE_EMPTY_ICON_CLASS } from "../../lib/ui";

// The Menu tab: "Smart Menu" and ONE paragraph, both in one text style, no
// list and no second style (Pato, MESITA-7144). Its glyph is an open menu,
// not a fork and knife (Pato, MESITA-2623).
// ABOUT MESITA, NEVER THE PLACE (Pato, MESITA-3415): what Mesita will launch,
// never that this place has no menu. Order and pay leads, at the table or for
// takeaway, then the visual menu and asking AI, then Coming soon (Pato,
// MESITA-4884). In the guest's language; "Smart Menu" stays English, a
// product name. The phone's MenuTab (menu-panel.tsx) is the same screen.
const ONE_STYLE = "text-foreground text-sm leading-relaxed";

export function SoonScreen() {
  const t = usePlaceProfileT();
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <span className={PLACE_EMPTY_ICON_CLASS}>
        <BookOpen className="h-7 w-7" strokeWidth={2} aria-hidden />
      </span>
      <h3 className={`${ONE_STYLE} mt-4 font-normal`}>Smart Menu</h3>
      <p className={`${ONE_STYLE} max-w-[40ch]`}>{t("smartMenu")}</p>
    </div>
  );
}
