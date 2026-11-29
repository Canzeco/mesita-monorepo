import { useState } from "react";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";

import { useGate } from "@/features/auth";
import { CalendarScreen } from "@/features/settings/screens/calendar-screen";
import { ReservationsScreen, type BookingsTab } from "@/features/reservations/screens/list-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The Bookings tab: Calendar | Upcoming | Past, one screen (MESITA-5201).
 *  `?half=calendar` opens it on Calendar (old /me/calendar links). Members
 *  only; the tab is hidden signed out. */
export default function Route() {
  const router = useRouter();
  const { member } = useGate();
  const params = useLocalSearchParams<{ half?: string }>();
  // A new ?half (Integrations' Calendar row, on a mounted tab) picks again;
  // a tap picks without touching the address.
  const [picked, setPicked] = useState<{ from?: string; half: BookingsTab }>({ from: params.half, half: tabOf(params.half) });
  if (picked.from !== params.half) setPicked({ from: params.half, half: tabOf(params.half) });
  const half = picked.half;
  const setHalf = (next: BookingsTab) => setPicked({ from: params.half, half: next });
  if (!member) return <Redirect href="/me" />;
  return (
    <ReservationsScreen
      half={half}
      onHalf={setHalf}
      calendar={<CalendarScreen />}
      onFind={() => router.navigate("/")}
      onOpen={(id) => router.push({ pathname: "/reservations/[id]", params: { id } })}
    />
  );
}

function tabOf(half: string | undefined): BookingsTab {
  return half === "calendar" || half === "past" ? half : "upcoming";
}
