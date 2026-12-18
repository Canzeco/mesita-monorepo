import { notFound } from "next/navigation";
import { TeamCard } from "@/components/team/TeamCard";
import { getManagePlace } from "@/lib/place-view";
import { ReservationsPanel } from "../reservations/ReservationsPanel";
import { LeavePlace } from "../settings/LeavePlace";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.general"); } };

// General (MESITA-4528): the place's configuration on one page (MESITA-4534).
// Plain cards, no lists and no section headings (MESITA-4553, Pato: "no
// fucking logs nor weird sections in general"): Reservations, Visibility (its own card, MESITA-6693),
// Team, then Leave place (no Place card, MESITA-6552; no Notifications, MESITA-7231: nothing sends them). Each card keeps its old address as an anchor
// (#reservations; #settings is Team), where /places/<id>/<tab> redirects.
// MESITA-6301 (Pato's design review, 2026-12-07): the page is full width
// (PlaceScroll), every card is SettingsRows' one pattern. No All products link
// (MESITA-7236): the page listed products that do not exist.
// MESITA-6954 (Pato, 2026-12-14: "in general don't use two columns"): one
// full-width column, top to bottom, Leave place last (two columns since
// MESITA-6781).
// No Waiter phones card (MESITA-7118): any phone that scans a guest's QR takes
// the payment.
export default async function GeneralPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const manage = await getManagePlace(id);
  if (!manage) notFound();
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <div id="reservations" className="flex scroll-mt-4 flex-col gap-4 sm:gap-6">
        <ReservationsPanel />
      </div>
      <div id="settings" className="scroll-mt-4">
        <TeamCard placeId={id} />
      </div>
      {/* Staff without a seat have no place to leave. */}
      {manage.role !== "superadmin" ? <LeavePlace placeId={id} owner={manage.manager?.role === "owner"} /> : null}
    </div>
  );
}
