import { useRouter } from "expo-router";

import { AskScreen } from "@/features/ask/screens/ask-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  return (
    <AskScreen
      onPlace={(id) => router.push({ pathname: "/place/[id]", params: { id } })}
      onReservation={(id) => router.push({ pathname: "/reservations/[id]", params: { id } })}
    />
  );
}
