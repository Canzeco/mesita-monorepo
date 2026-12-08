import { notFound } from "next/navigation";
import { getManagePlace } from "@/lib/place-view";
import { LeavePlace } from "./LeavePlace";
import { PlaceCard } from "./PlaceCard";
import { TeamCard } from "@/components/team/TeamCard";

// The place's settings only: Place and Team (MESITA-3171, Pato: "use standard names for the boxes. short"), as
// cards of rows like Billing and Premier (MESITA-3196). The header already says the place's name and "Mesita
// staff". Your email and sign-out live in Account alone (MESITA-3154).
// Reservations left for its own Reservations page (MESITA-3600).
// Design pass (MESITA-5805): Leave place is no longer a row of Place but its
// own card, last on the page, in the destructive colour, and it asks in the
// kit's ConfirmDialog. The cards draw on the client so their explanations read
// in the owner's language (MESITA-5825).
export async function SettingsSection({ id }: { id: string }) {
  const manage = await getManagePlace(id);
  if (!manage) notFound();

  // Siblings, not one box (MESITA-6313): each card is its own tile in
  // General's two-column masonry. #settings (where /settings redirects) is the
  // Place card.
  return (
    <>
      <div id="settings" className="scroll-mt-4">
        <PlaceCard
          listed={manage.place.listed !== false}
          staff={manage.role === "superadmin"}
          manager={manage.manager ? { role: manage.manager.role, method: manage.manager.method } : null}
        />
      </div>
      <TeamCard placeId={id} />
      {manage.role !== "superadmin" ? <LeavePlace placeId={id} owner={manage.manager?.role !== "editor"} /> : null}
    </>
  );
}
