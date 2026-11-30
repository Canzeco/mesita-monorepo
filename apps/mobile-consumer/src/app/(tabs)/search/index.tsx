import { useRouter } from "expo-router";

import { SearchScreen } from "@/features/discovery/screens/search-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  return (
    <SearchScreen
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
