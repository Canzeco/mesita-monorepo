import { useRouter } from "expo-router";

import { SavedScreen } from "@/features/discovery/screens/saved-screen";
import { reserveHref, useLiveTableLines } from "@/features/reservations";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  // The guest's live tables on Liked's cards, as on Home (MESITA-6292).
  const { live, tables } = useLiveTableLines();
  return (
    <SavedScreen
      tables={tables}
      nav={{
        onOpenPlace: (id) => router.push({ pathname: "/place/[id]", params: { id } }),
        onReserve: (placeId) => router.push(reserveHref(live, placeId)),
        onOffers: (id) => router.push({ pathname: "/place/[id]/offers", params: { id } }),
      }}
    />
  );
}
