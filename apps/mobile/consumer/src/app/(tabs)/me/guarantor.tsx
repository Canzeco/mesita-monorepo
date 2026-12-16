import { useLocalSearchParams } from "expo-router";

import { GuarantorScreen } from "@/features/settings/screens/guarantor-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { key, account } = useLocalSearchParams<{ key: string; account: string }>();
  return <GuarantorScreen linkKey={typeof key === "string" ? key : ""} accountId={typeof account === "string" ? account : undefined} />;
}
