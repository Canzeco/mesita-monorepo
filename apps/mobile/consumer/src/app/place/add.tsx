import { useLocalSearchParams } from "expo-router";

import { openAddPlace } from "@/features/place";
import { AddPlaceScreen } from "@/features/place/screens/add-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { lat, lng, q, code } = useLocalSearchParams<{ lat?: string; lng?: string; q?: string; code?: string }>();
  const near = lat && lng && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) ? { lat: Number(lat), lng: Number(lng) } : null;
  return <AddPlaceScreen near={near} initialTerm={q ?? ""} referralCode={code ?? null} onPick={openAddPlace} />;
}
