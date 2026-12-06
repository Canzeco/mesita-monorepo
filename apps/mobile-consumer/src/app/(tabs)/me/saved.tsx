import { useRouter } from "expo-router";

import { SavedScreen } from "@/features/discovery/screens/saved-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  return (
    <SavedScreen
      nav={{
        onOpenPlace: (id) => router.push({ pathname: "/place/[id]", params: { id } }),
        onReserve: (placeId) => router.push({ pathname: "/reserve/[placeId]", params: { placeId } }),
        onOffers: (id) => router.push({ pathname: "/place/[id]/offers", params: { id } }),
      }}
    />
  );
}
