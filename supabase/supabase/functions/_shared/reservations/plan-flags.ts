// MESITA-4393. Two facts the reserve form needs before it shows a count, a
// "No reservations left" notice or the Pro offer, so it never blocks or
// upsells a guest the server would treat differently:
//
//   cap_lifted   nothing caps this guest: the monthly limit is switched off
//                on Admin › Settings › Reservations (MESITA-7158). Phone
//                builds then show no count and block nothing.
//   cap_override the guest has an operator cap (readCapOverride, exactly
//                what monthlyReservationCap enforces), so Pro would not
//                change their cap and must not be offered.
//   test_call    Who the agent calls is Test number or Guest's phone
//                (testCall.enabled). Production is enabled false. The reserve
//                form then adds its Test step (MESITA-5000).
//
// Only consumer-plan-get imports this file, so editing it redeploys
// that one function.

import { readCapOverride } from "./reservation-cap.ts";

type PlanFlags = {
  cap_lifted: boolean;
  cap_override: boolean;
  test_call: boolean;
};

/** The flags, or null when the settings read failed: the caller then
 *  leaves them out of its reply and the reserve form fails open. */
export function planFlags(
  row: { reservation_cap_override?: unknown } | null | undefined,
  cap: number | null,
  reservationsConfig: unknown,
  configReadFailed = false,
): PlanFlags | null {
  if (configReadFailed) return null;
  const cfg = reservationsConfig as {
    testCall?: { enabled?: unknown };
  } | null | undefined;
  return {
    cap_lifted: cap === null,
    cap_override: readCapOverride(row?.reservation_cap_override) !== null,
    // Both testing modes set enabled; Production turns it off.
    test_call: cfg?.testCall?.enabled === true,
  };
}
