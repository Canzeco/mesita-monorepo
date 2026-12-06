import { MeScreen } from "@/components/consumer/me/MeScreen";
import { RowFallback } from "@/components/consumer/home/DiscoverFallback";

// /me/saved's frame while the page arrives: Home's row skeleton, the same
// bones the list shows until the local hearts are read (MESITA-5373).
export default function SavedLoading() {
  return (
    <MeScreen title="Liked">
      <RowFallback />
    </MeScreen>
  );
}
