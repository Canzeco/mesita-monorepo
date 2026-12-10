import { notFound } from "next/navigation";
import { getManagePlace } from "@/lib/place-view";
import { LeavePlace } from "./LeavePlace";
import { NotificationsCard } from "../general/NotificationsCard";
import { TeamCard } from "@/components/team/TeamCard";

// The place's settings after Reservations: Notifications, Team and Leave
// place (MESITA-3171, Pato: "use standard names for the boxes. short"), as
// cards of rows like Billing and Premier (MESITA-3196). Your email and
// sign-out live in Account alone (MESITA-3154).
// Design pass (MESITA-5805): Leave place is its own card, last on the page,
// in the destructive colour, and it asks in the kit's ConfirmDialog. The
// cards draw on the client so their explanations read in the owner's language
// (MESITA-5825).
// MESITA-6552 (Pato, 2026-12-09: "i don't like the place box, your role must
// be displayed in team"): the Place card is gone. Visibility closes the
// Reservations card, your role heads Team, and a Notifications card (your own
// switches; none for Mesita staff without a live seat, MESITA-6589) comes first.
export async function SettingsSection({ id }: { id: string }) {
  const manage = await getManagePlace(id);
  if (!manage) notFound();

  // Siblings, not one box (MESITA-6313): each card is its own tile in
  // General's two-column masonry. #settings (where /settings redirects) is the
  // Team card.
  return (
    <>
      {manage.notifications ? (
        <div id="notifications" className="scroll-mt-4">
          <NotificationsCard placeId={id} initial={manage.notifications} />
        </div>
      ) : null}
      <div id="settings" className="scroll-mt-4">
        <TeamCard placeId={id} />
      </div>
      {manage.role !== "superadmin" ? <LeavePlace placeId={id} owner={manage.manager?.role !== "editor"} /> : null}
    </>
  );
}
