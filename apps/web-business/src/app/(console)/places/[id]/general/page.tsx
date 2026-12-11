import Link from "next/link";
import { HeaderActions } from "@/components/shell/HeaderActions";
import { PLACE_TAB_META } from "@/components/shell/place-tab-meta";
import { placeTabHref } from "@/lib/routes";
import { QUIET_PILL_CLASS } from "@/components/shell/Page";
import { ReservationsPanel } from "../reservations/ReservationsPanel";
import { SettingsSection } from "../settings/SettingsSection";
import { GENERAL_COLUMNS_CLASS } from "./columns";

export const dynamic = "force-dynamic";
export const metadata = { title: "General" };

// General (MESITA-4528): the place's configuration on one page (MESITA-4534).
// Plain cards, no lists and no section headings (MESITA-4553, Pato: "no
// fucking logs nor weird sections in general"): Reservations, Visibility (its own card since MESITA-6693),
// Notifications, Team, then Leave place (MESITA-6552 dropped the Place card). Each card keeps its old address as an anchor
// (#reservations; #settings is Team), where /places/<id>/<tab> redirects.
// MESITA-6301 (Pato's design review, 2026-12-07): the page is full width
// (PlaceScroll), every card is SettingsRows' one pattern, and All products is
// a quiet pill in the header (HeaderActions) instead of floating at the foot.
// MESITA-6313: the cards sit in two columns, as on Profile.
export default async function GeneralPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <>
      <HeaderActions>
        <Link href={placeTabHref(id, "all")} className={QUIET_PILL_CLASS}>
          <PLACE_TAB_META.all.icon size={18} aria-hidden />
          All products
        </Link>
      </HeaderActions>
      <div className={GENERAL_COLUMNS_CLASS}>
        <div id="reservations" className="flex scroll-mt-4 flex-col gap-4">
          <ReservationsPanel />
        </div>
        <SettingsSection id={id} />
      </div>
    </>
  );
}
