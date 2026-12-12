import { useLocalSearchParams, useRouter } from "expo-router";

import { useMemberPush, useRequireAccount } from "@/features/auth";
import { SearchScreen } from "@/features/discovery/screens/search-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  // Members' screens ask a guest without an account first (MESITA-5511);
  // Create a place needs none (MESITA-6761).
  const memberPush = useMemberPush();
  const requireAccount = useRequireAccount();
  // /place/google/<gid> deep links rewrite here (MESITA-5400): the sheet
  // opens on mount instead of from a tap on a googleOnly result.
  const { gid } = useLocalSearchParams<{ gid?: string }>();
  return (
    <SearchScreen
      initialGid={gid ?? null}
      onChooseLocation={() => router.push("/location")}
      onMenu={() => router.push({ pathname: "/categories", params: { from: "search" } })}
      onOpen={(id) => router.push({ pathname: "/place/[id]", params: { id } })}
      onReserve={(id) => memberPush(`/reserve/${encodeURIComponent(id)}`)}
      onOffers={(id) => memberPush(`/place/${encodeURIComponent(id)}/offers`)}
      onAdd={(at, q) => router.push(`/place/add?${new URLSearchParams({ ...(at ? { lat: String(at.lat), lng: String(at.lng) } : {}), ...(q ? { q } : {}) }).toString()}`)}
      onSignIn={(intent) => requireAccount("/search", intent)}
    />
  );
}
