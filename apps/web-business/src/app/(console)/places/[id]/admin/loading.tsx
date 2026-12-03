import { PlacePageLoading } from "@/components/place-manage/PlacePageLoading";

// Admin while its server data answers (MESITA-5466).
export default function Loading() {
  return <PlacePageLoading label="Admin" cards={[3, 2, 2]} />;
}
