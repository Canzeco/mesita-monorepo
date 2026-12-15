import { useRouter } from "expo-router";

import { RefundsScreen } from "@/features/settings/screens/refunds-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  return <RefundsScreen onOpen={(placeId, entry) => router.push({ pathname: "/me/credit", params: { placeId, entry } })} />;
}
