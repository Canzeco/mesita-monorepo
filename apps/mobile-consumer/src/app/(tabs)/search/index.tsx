import { useLocalSearchParams, useRouter } from "expo-router";

import { SearchScreen } from "@/features/discovery/screens/search-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  // /place/google/<gid> deep links rewrite here (MESITA-5400): the sheet
  // opens on mount instead of from a tap on a googleOnly result.
  const { gid } = useLocalSearchParams<{ gid?: string }>();
  return (
    <SearchScreen
      initialGid={gid ?? null}
      onChooseLocation={() => router.push("/location")}
      onMenu={() => router.push({ pathname: "/categories", params: { from: "search" } })}
      onOpen={(id) => router.push({ pathname: "/place/[id]", params: { id } })}
      onReserve={(id) => router.push({ pathname: "/reserve/[placeId]", params: { placeId: id } })}
      onOffers={(id) => router.push({ pathname: "/place/[id]/offers", params: { id } })}
      onAdd={(at, q) => router.push({ pathname: "/place/add", params: { ...(at ? { lat: String(at.lat), lng: String(at.lng) } : {}), ...(q ? { q } : {}) } })}
      onSignIn={() => router.push("/me")}
    />
  );
}
