import { PlacePageLoading } from "@/components/place-manage/PlacePageLoading";
import { GENERAL_COLUMNS_CLASS } from "./columns";

// General while its server data answers (MESITA-5466): Reservations, Place,
// Team and Leave place, in their order and row counts (MESITA-5805), in the
// page's two columns (MESITA-6313).
export default function Loading() {
  return <PlacePageLoading label="General" cards={[2, 2, 2, 0]} className={`w-full ${GENERAL_COLUMNS_CLASS}`} />;
}
