import { AllowPush, usePushPermission } from "@/features/notifications";
import { useT } from "@/lib/i18n/useT";

import { Box } from "./box";

/** The answer comes as a notification: while they are off, the way on. On Sent
 *  and on a reservation the place has not answered. */
export function TurnOnPush() {
  const t = useT();
  const push = usePushPermission();
  if (!push || push === "granted") return null;
  return (
    <Box title={t("bookings.reserve.turnOn")} line={t("bookings.reserve.turnOnLine")}>
      <AllowPush />
    </Box>
  );
}

/** WHAT HAPPENS NEXT (Pato, 2026-12-17, MESITA-7256): Mesita's AI phone agent
 *  calls the place, and the answer comes as a notification, so the button that
 *  turns them on is right here while they are off. */
export function AgentCalls({ place }: { place: string }) {
  const t = useT();
  const on = usePushPermission() === "granted";
  return (
    <Box title={t("bookings.reserve.weCall")} line={t(on ? "bookings.reserve.agentCallsOn" : "bookings.reserve.agentCalls", { place })}>
      <AllowPush />
    </Box>
  );
}
