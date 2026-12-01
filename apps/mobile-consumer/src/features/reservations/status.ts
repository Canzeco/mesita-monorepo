import type { TicketStatus } from "@/components/status-box";

// A RESERVATION'S ONE STATUS (MESITA-5282), the web's lib/reservation-status.ts
// on the server's own words (pending · confirmed · declined · cancelled ·
// unreachable · unresolved):
//   Booking · Moving · Your turn (amber) · Confirmed (green) · Passed ·
//   Cancelled · Place cancelled · Place said no · No answer · Not booked (grey).

export type StatusFacts = {
  state: string;
  when: string;
  attemptsState: string | null;
  offers: number;
  changeState: string | null;
  changeExpiresAt: string | null;
  cancelledBy: string | null;
  modificationOf: string | null;
};

/** The reservation EFs' grace: still at the table. */
const PASSED_GRACE_MS = 4 * 3600_000;

/** Still live and ahead of us: the guest can move or cancel it. */
export function isLive(r: Pick<StatusFacts, "state" | "when">, nowMs: number): boolean {
  const at = Date.parse(r.when);
  return (r.state === "pending" || r.state === "confirmed") && Number.isFinite(at) && at >= nowMs;
}

/** The happy path, in order (the web's lib/reservation-state.ts
 *  RESERVATION_FLOW): the detail ticket draws it as a stepper. */
export type ReservationPhase = "created" | "booking" | "confirmed" | "passed" | "cancelled" | "failed";
export const RESERVATION_FLOW: ReservationPhase[] = ["created", "booking", "confirmed", "passed"];

/** Phase labels for the stepper, the web's stateMeta(...).label. */
export const PHASE_LABEL: Record<ReservationPhase, string> = {
  created: "Created",
  booking: "Booking",
  confirmed: "Confirmed",
  passed: "Passed",
  cancelled: "Cancelled",
  failed: "Not confirmed",
};

/** Off the happy path (cancelled/failed): the stepper draws nothing for it,
 *  the banner stands in its place (the web's ReservationDetailBody). */
export function reservationPhase(r: StatusFacts): ReservationPhase {
  const at = Date.parse(r.when);
  switch (r.state) {
    case "cancelled":
      return "cancelled";
    case "declined":
    case "unreachable":
    case "unresolved":
      return "failed";
    case "confirmed":
      return Number.isFinite(at) && at < Date.now() - PASSED_GRACE_MS ? "passed" : "confirmed";
    default:
      if (Number.isFinite(at) && at < Date.now()) return "failed";
      return r.attemptsState != null ? "booking" : "created";
  }
}

export function reservationStatus(r: StatusFacts, nowMs: number): TicketStatus {
  const at = Date.parse(r.when);
  switch (r.state) {
    case "cancelled":
      return r.cancelledBy === "business" ? { label: "Place cancelled", tone: "grey" } : { label: "Cancelled", tone: "grey" };
    case "declined":
      return { label: "Place said no", tone: "grey" };
    case "unreachable":
      return { label: "No answer", tone: "grey" };
    case "unresolved":
      return { label: "Not booked", tone: "grey" };
    case "confirmed": {
      if (Number.isFinite(at) && at < nowMs - PASSED_GRACE_MS) return { label: "Passed", tone: "grey" };
      const exp = r.changeExpiresAt ? Date.parse(r.changeExpiresAt) : NaN;
      if (r.changeState === "proposed" && Number.isFinite(exp) && exp > nowMs) return { label: "Your turn", tone: "amber" };
      return { label: "Confirmed", tone: "green" };
    }
    default:
      if (Number.isFinite(at) && at < nowMs) return { label: "Not booked", tone: "grey" };
      if (r.offers > 0 && r.attemptsState !== "running") return { label: "Your turn", tone: "amber" };
      if (r.modificationOf) return { label: "Moving", tone: "amber" };
      return { label: "Booking", tone: "amber" };
  }
}
