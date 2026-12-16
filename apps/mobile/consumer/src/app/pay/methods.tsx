import { useRouter } from "expo-router";

import { CardScreen } from "@/features/settings/screens/card-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  return (
    <CardScreen
      onOpen={(id) => router.push({ pathname: "/pay/saved-card", params: { id } })}
      onAddCard={() => router.push("/pay/add-card")}
    />
  );
}
