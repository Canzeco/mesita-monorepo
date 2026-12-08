import { PlacePageLoading } from "@/components/place-manage/PlacePageLoading";

// General while its server data answers (MESITA-5466): Reservations, Place,
// Team and Leave place, in their order and row counts (MESITA-5805).
export default function Loading() {
  return <PlacePageLoading label="General" cards={[2, 2, 2, 0]} />;
}
