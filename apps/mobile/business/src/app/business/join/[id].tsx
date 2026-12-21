import { useLocalSearchParams } from "expo-router";

import { JoinScreen } from "@/features/business/screens/join-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <JoinScreen inviteId={id} />;
}
