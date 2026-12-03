import { PlacePageLoading } from "@/components/place-manage/PlacePageLoading";

// General while its server data answers (MESITA-5466).
export default function Loading() {
  return <PlacePageLoading label="General" cards={[3, 2]} />;
}
