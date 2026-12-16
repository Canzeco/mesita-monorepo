import { useRouter } from "expo-router";

import { AskScreen } from "@/features/ask/screens/ask-screen";
import { reserveHref, useLiveTables } from "@/features/reservations";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const live = useLiveTables();
  return (
    <AskScreen
      onPlace={(id) => router.push({ pathname: "/place/[id]", params: { id } })}
      onReserve={(id) => router.push(reserveHref(live, id))}
      onReservation={(id) => router.push({ pathname: "/reservations/[id]", params: { id } })}
    />
  );
}
