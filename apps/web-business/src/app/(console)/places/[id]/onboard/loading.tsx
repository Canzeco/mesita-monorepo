import { PlacePageLoading } from "@/components/place-manage/PlacePageLoading";

// Onboard while its server data answers (MESITA-5597): three steps, one row each.
export default function Loading() {
  return <PlacePageLoading label="Onboard" cards={[1, 1, 1]} />;
}
