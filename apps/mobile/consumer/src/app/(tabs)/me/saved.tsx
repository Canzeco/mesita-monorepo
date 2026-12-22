import { useRouter } from "expo-router";
import { useMemo } from "react";

import { SavedScreen } from "@/features/discovery/screens/saved-screen";
import { reserveHref, useLiveTables, whenLine } from "@/features/reservations";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  // The guest's live tables on Liked's cards, as on Home (MESITA-6292, the deleted web guest app's SavedPage).
  const live = useLiveTables();
  const tables = useMemo(
    () => new Map([...live].map(([placeId, t]) => [placeId, { label: t.label, when: whenLine(t.when, t.timezone) }])),
    [live],
  );
  return (
    <SavedScreen
      tables={tables}
      nav={{
        onOpenPlace: (id) => router.push({ pathname: "/place/[id]", params: { id } }),
        onReserve: (placeId) => router.push(reserveHref(live, placeId)),
        onOffers: (id) => router.push({ pathname: "/place/[id]/offers", params: { id } }),
        onBid: () => router.push("/pay/bid"),
      }}
    />
  );
}
