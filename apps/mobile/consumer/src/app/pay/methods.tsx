import { useRouter } from "expo-router";

import { CardScreen } from "@/features/settings/screens/card-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  return <CardScreen onAddCard={() => router.push("/pay/add-card")} />;
}
