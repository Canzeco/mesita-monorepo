import { useLocalSearchParams } from "expo-router";

import { InboxScreen } from "@/features/business/screens/inbox-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <InboxScreen placeId={placeId} />;
}
