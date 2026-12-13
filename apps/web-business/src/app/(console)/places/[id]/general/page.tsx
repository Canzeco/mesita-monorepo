import Link from "next/link";
import { notFound } from "next/navigation";
import { TeamCard } from "@/components/team/TeamCard";
import { getManagePlace } from "@/lib/place-view";
import { HeaderActions } from "@/components/shell/HeaderActions";
import { PLACE_TAB_META } from "@/components/shell/place-tab-meta";
import { placeTabHref } from "@/lib/routes";
import { QUIET_PILL_CLASS } from "@/components/shell/Page";
import { ReservationsPanel } from "../reservations/ReservationsPanel";
import { LeavePlace } from "../settings/LeavePlace";
import { NotificationsCard } from "./NotificationsCard";
import { WaiterPhonesCard } from "./WaiterPhonesCard";
import { GENERAL_COLUMN_CLASS, GENERAL_COLUMNS_CLASS } from "./columns";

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
// MESITA-6781 (Pato's canvas): two columns, the place (Reservations, Visibility,
// Leave place) beside its people (Notifications, Team).
// MESITA-6780: Waiter phones sits under Team (#waiter-phones): the phones the
// owner pairs with a QR, the only ones that scan guests and take payments.
export default async function GeneralPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const manage = await getManagePlace(id);
  if (!manage) notFound();
  return (
    <>
      <HeaderActions>
        <Link href={placeTabHref(id, "all")} className={QUIET_PILL_CLASS}>
          <PLACE_TAB_META.all.icon size={18} aria-hidden />
          All products
        </Link>
      </HeaderActions>
      <div className={GENERAL_COLUMNS_CLASS}>
        <div className={GENERAL_COLUMN_CLASS}>
          <div id="reservations" className="flex scroll-mt-4 flex-col gap-4 sm:gap-6">
            <ReservationsPanel />
          </div>
          {/* Staff without a seat have no place to leave. */}
          {manage.role !== "superadmin" ? (
            <div className="order-last lg:order-none">
              <LeavePlace placeId={id} owner={manage.manager?.role !== "editor"} />
            </div>
          ) : null}
        </div>
        <div className={GENERAL_COLUMN_CLASS}>
          {/* Your own switches; none for staff without a live seat (MESITA-6589). */}
          {manage.notifications ? (
            <div id="notifications" className="scroll-mt-4">
              <NotificationsCard placeId={id} initial={manage.notifications} />
            </div>
          ) : null}
          <div id="settings" className="scroll-mt-4">
            <TeamCard placeId={id} />
          </div>
          <div id="waiter-phones" className="scroll-mt-4">
            <WaiterPhonesCard placeId={id} />
          </div>
        </div>
      </div>
    </>
  );
}
