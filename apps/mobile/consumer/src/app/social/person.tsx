import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo } from "react";

import { reserveHref, useLiveTables, whenLine } from "@/features/reservations";
import { PersonScreen } from "@/features/social/screens/person-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const params = useLocalSearchParams<{ placeId: string; kind: string; at: string }>();
  const router = useRouter();
  const live = useLiveTables();
  const tables = useMemo(
    () => new Map([...live].map(([placeId, t]) => [placeId, { label: t.label, when: whenLine(t.when, t.timezone) }])),
    [live],
  );
  const event = {
    placeId: typeof params.placeId === "string" ? params.placeId : "",
    kind: typeof params.kind === "string" ? params.kind : "",
    at: typeof params.at === "string" ? params.at : "",
  };
  return (
    <PersonScreen
      event={event}
      onReport={() => router.push({ pathname: "/social/report", params: event })}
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
