import { useLocalSearchParams, useRouter } from "expo-router";

import { SearchScreen } from "@/features/discovery/screens/search-screen";

import { reserveHref, useLiveTables } from "@/features/reservations";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const live = useLiveTables();
  // /place/google/<gid> deep links rewrite here (MESITA-5400): the sheet
  // opens on mount instead of from a tap on a googleOnly result.
  const { gid } = useLocalSearchParams<{ gid?: string }>();
  return (
    <SearchScreen
      initialGid={gid ?? null}
      onChooseLocation={() => router.push("/location")}
      onAsk={() => router.push("/ask")}
      onMenu={() => router.push({ pathname: "/categories", params: { from: "search" } })}
      onOpen={(id) => router.push({ pathname: "/place/[id]", params: { id } })}
      onReserve={(id) => router.push(reserveHref(live, id))}
      onOffers={(id) => router.push({ pathname: "/place/[id]/offers", params: { id } })}
      onAdd={(at, q) => router.push(`/place/add?${new URLSearchParams({ ...(at ? { lat: String(at.lat), lng: String(at.lng) } : {}), ...(q ? { q } : {}) }).toString()}`)}
    />
  );
}
