import { PlacePageLoading } from "@/components/place-manage/PlacePageLoading";

// All while its server data answers (MESITA-5466).
export default function Loading() {
  return <PlacePageLoading label="All" cards={[5]} />;
}
