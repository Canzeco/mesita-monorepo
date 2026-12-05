// Adapter: a consumer-reservations-list row → the ReservationItem shape
// the reservation UI speaks. Keeping the mapping in one place means the EF
// contract and the view model evolve independently.
//
// THE STATUS IS THE CATALOG'S (MESITA-5580): the row's `ticket_status`, read
// by lib/reservation-status.ts. This file decides no status. It writes the
// NOTE under a booking: the one sentence the status does not say (when
// Mesita calls next, a table being moved, the place's terms, who cancelled,
// why it ended), keyed by the catalog status and the row's own facts.

import type { EFReservationRow } from "@/lib/api/reservations";
import { placeTz } from "@mesita/place-profile/lib/place-time";
import { isOver, offerWaits, reservationStatus, type ReservationStatusKey } from "@/lib/reservation-status";
import type { ReservationItem } from "@/lib/reservation-types";

// reserved_at is an instant; we render it back on the PLACE's wall clock (its
// own zone, MESITA-3626) so the guest sees the slot they picked.

function noteFor(
  status: ReservationStatusKey,
  row: EFReservationRow,
): string | undefined {
  switch (status) {
    case "pending": {
      // A retry: 5 minutes after no answer, or later after an outage or the
      // place's daily call cap (MESITA-5009), on the place's wall clock.
      if ((row.call_attempts ?? 0) > 0 && row.attempts_state === "scheduled") {
        const when = row.next_attempt_at
          ? formatReservationWhen(row.next_attempt_at, row.place?.timezone)
          : "";
        return when
          ? `The place didn't pick up. Mesita tries again ${when}.`
          : "The place didn't pick up. Mesita tries again soon.";
      }
      if (row.modification_of) {
        return "Mesita is asking the place to move your table. Until it says yes, your table stays as it was.";
      }
      // The first call waits until the place opens (MESITA-3626): a ticket
      // parked for later says when, on the place's clock.
      const at = row.attempts_state === "scheduled" && row.next_attempt_at
        ? new Date(row.next_attempt_at).getTime()
        : NaN;
      if (Number.isFinite(at) && at > Date.now() + 60_000) {
        return `Mesita calls the place ${formatReservationWhen(row.next_attempt_at!, row.place?.timezone)}.`;
      }
      // A call ended and the next step is not set yet.
      if ((row.call_attempts ?? 0) > 0) return "Mesita is working on your booking. You'll see the answer here.";
      return "Mesita is about to call the place to book your table.";
    }
    case "calling":
      return row.modification_of
        ? "Mesita is on the phone with the place to move your table. Until it says yes, your table stays as it was."
        : "Mesita is on the phone with the place — you'll see the answer here.";
    case "confirmed": {
      // The terms a1 accepted for the guest (MESITA-4076): a table time
      // limit, a tolerance. Said in the place's words, as a1 recorded them.
      // The time itself is the headline: reserved_at is the booked time,
      // moved by the confirmed outcome when a1 took another time inside the
      // guest's window (MESITA-3957). No terms → no note (MESITA-3649).
      const terms = (row.confirmed_terms ?? "").trim().replace(/[.\s]+$/, "");
      return terms ? `The place's terms: ${terms}.` : undefined;
    }
    // A note never restates the status (MESITA-3649): a completed table
    // says nothing more.
    case "completed":
      return undefined;
    case "cancelled":
      // Who cancelled (MESITA-5282): the place's own cancel says so.
      return row.cancelled_by === "business" ? "The place cancelled this table." : undefined;
    case "declined":
      return "The place couldn't take this booking. Try another time.";
    case "expired":
      switch (row.state) {
        case "unreachable":
          return "The place didn't answer Mesita's calls. Try again or pick another time.";
        case "unresolved":
          // Terminal (Docs § E): nothing calls again (MESITA-4141).
          return "The call ended without a table. Reserve again.";
        default:
          // Still pending when its time came (MESITA-5282).
          return "Its time came before the place confirmed. Reserve again.";
      }
    default:
      return undefined;
  }
}

function formatReservationWhen(iso: string, tz: string | null | undefined): string {
  const TZ = placeTz(tz);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const weekday = d.toLocaleDateString("en-US", {
    weekday: "short",
    timeZone: TZ,
  });
  const monthDay = d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: TZ,
  });
  const time = d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: TZ,
  });
  return `${weekday} ${monthDay} · ${time}`;
}

function normalizeClientAlternatives(
  raw: EFReservationRow["alternatives"],
): ReservationItem["alternatives"] {
  if (!Array.isArray(raw)) return undefined;
  const out: NonNullable<ReservationItem["alternatives"]> = [];
  for (const item of raw.slice(0, 8)) {
    if (typeof item === "string") {
      const t = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(item);
      out.push(
        t
          ? { time: `${t[1].padStart(2, "0")}:${t[2]}`, note: item.trim() }
          : { time: "", note: item.trim() },
      );
      continue;
    }
    if (item && typeof item === "object") {
      const time = typeof item.time === "string" ? item.time : "";
      const date = typeof item.date === "string" ? item.date : undefined;
      const note = typeof item.note === "string" ? item.note : undefined;
      if (time || note) {
        out.push({ time, ...(date ? { date } : {}), ...(note ? { note } : {}) });
      }
    }
  }
  return out.length ? out : undefined;
}

/** The place's proposed change, while the guest can still answer it. */
function pendingChangeOf(row: EFReservationRow): ReservationItem["pendingChange"] {
  if (row.state !== "confirmed" || row.change_state !== "proposed") return undefined;
  const exp = row.change_expires_at ? new Date(row.change_expires_at).getTime() : NaN;
  if (!Number.isFinite(exp) || exp <= Date.now()) return undefined;
  const when = row.change_reserved_at
    ? formatReservationWhen(row.change_reserved_at, row.place?.timezone)
    : "";
  const size = row.change_party_size ?? undefined;
  if (!when && !size) return undefined;
  return {
    ...(when ? { when } : {}),
    ...(size ? { partySize: size } : {}),
    ...(row.change_note ? { note: row.change_note } : {}),
  };
}

export function toReservationItem(row: EFReservationRow, nowMs: number = Date.now()): ReservationItem {
  const status = reservationStatus(row, nowMs);
  const state = status.key;
  // A reservation is still yours to move while it's live and ahead of us: the
  // server refuses both once the slot's time passes, with no grace (MESITA-4139).
  const movable = !isOver(state) && !(new Date(row.reserved_at).getTime() < nowMs);
  const alternatives = normalizeClientAlternatives(row.alternatives);
  // Not while the call that brought the offers is still on (MESITA-5282).
  const counterOffer = offerWaits(row) && (alternatives?.length ?? 0) > 0;
  const pendingChange = pendingChangeOf(row);
  return {
    id: row.id,
    projectId: row.place?.id ?? "",
    placeName: row.place?.name ?? "Reservation",
    placePhoto: row.place?.photos?.[0] ?? null,
    when: formatReservationWhen(row.reserved_at, row.place?.timezone),
    reservedAt: row.reserved_at,
    placeTimezone: row.place?.timezone ?? null,
    placeHours: row.place?.hours ?? null,
    partySize: row.party_size,
    state,
    status,
    stateNote: counterOffer
      ? "The place offered other times — pick one below, or reschedule."
      : pendingChange
      ? "The place asked to change your table. Until you answer, it stays as it is."
      : noteFor(state, row),
    // The 8-digit code the agents speak on calls — the guest's handle on the booking.
    referenceCode: row.reference_code ?? undefined,
    notes: row.notes ?? undefined,
    canCancel: movable,
    canReschedule: movable,
    guestNotify: row.consumer_notify === "app" ? "app" : "call",
    guestConfirmedAt: row.consumer_confirmed_at ?? null,
    alternatives,
    pendingChange,
  };
}
