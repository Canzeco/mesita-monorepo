import { useLocalSearchParams } from "expo-router";

import { ReferralScreen } from "@/features/settings/screens/referral-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ReferralScreen id={typeof id === "string" ? id : ""} />;
}
