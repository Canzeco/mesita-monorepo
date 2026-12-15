"use client";

import { BookOpen } from "lucide-react";

import { usePlaceProfileT } from "../../i18n";
import { PlaceEmptyScreen } from "./empty-screen";

// The Menu tab's Soon screen (Pato, MESITA-2861); Vouchers has its own
// body. No next step. Its glyph is an open menu, not a fork and knife (Pato,
// MESITA-2623).
// ABOUT MESITA, NEVER THE PLACE (Pato, MESITA-3415: "mention more not like
// this place doesn't have a menu. but mention that mesita will launch menu
// for the next version"). The title is "Smart Menu" alone (MESITA-4314).
// Order and pay leads, at the table or for takeaway, then the visual menu and
// asking AI, then Coming soon (Pato, MESITA-4884: "Mesita focuses on table
// orders or takeaway orders. order and pay, clearer description"). The screen
// signals what is coming, for investors who audit the app, so it may promise
// a little ahead. In the guest's language; "Smart Menu" stays English, a
// product name.
export function SoonScreen() {
  const t = usePlaceProfileT();
  return (
    <PlaceEmptyScreen
      icon={BookOpen}
      title="Smart Menu"
      items={[
        <span key="lead" className="text-foreground font-semibold">
          {t("soonLead")}
        </span>,
        t("soonWhere"),
        <span key="menu" className="mt-3 block">
          {t("soonMenu")}
        </span>,
        <span key="soon" className="mt-3 block">
          {t("soonComing")}
        </span>,
      ]}
    />
  );
}
