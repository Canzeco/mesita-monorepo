import { PlacePageLoading } from "@/components/place-manage/PlacePageLoading";
import { GENERAL_COLUMNS_CLASS } from "./columns";

// General while its server data answers (MESITA-5466): Reservations and
// visibility, Notifications, Team and Leave place (MESITA-6552), in their
// order and row counts (MESITA-5805), in the page's two columns (MESITA-6313).
export default function Loading() {
  return <PlacePageLoading label="General" cards={[3, 4, 2, 0]} className={`w-full ${GENERAL_COLUMNS_CLASS}`} />;
}
