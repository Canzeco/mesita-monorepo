import { useLocalSearchParams } from "expo-router";

import { RefundScreen } from "@/features/settings/screens/refund-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RefundScreen id={typeof id === "string" ? id : ""} />;
}
