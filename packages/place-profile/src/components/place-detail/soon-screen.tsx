"use client";

import { BookOpen } from "lucide-react";

import { usePlaceProfileT } from "../../i18n";
import { PlaceEmptyScreen } from "./empty-screen";

// The Menu tab: the other empty tabs' screen and nothing more (Pato,
// MESITA-7418: "keep it simpler and minimalist"; a card with dishes and
// three rows lasted an hour, MESITA-7405): the open menu, "Smart Menu" and
// one short line.
// ABOUT MESITA, NEVER THE PLACE (Pato, MESITA-3415): what Mesita will launch,
// never that this place has no menu. "Smart Menu" stays English, a product
// name. The phone's MenuTab (menu-panel.tsx) is the same screen.
export function SoonScreen() {
  const t = usePlaceProfileT();
  return <PlaceEmptyScreen icon={BookOpen} title="Smart Menu" line={t("smartMenu")} />;
}
