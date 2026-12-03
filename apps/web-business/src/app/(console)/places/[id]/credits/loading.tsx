import { PlacePageLoading } from "@/components/place-manage/PlacePageLoading";

// Credit while its server data answers (MESITA-5466).
export default function Loading() {
  return <PlacePageLoading label="Credit" cards={[3]} />;
}
