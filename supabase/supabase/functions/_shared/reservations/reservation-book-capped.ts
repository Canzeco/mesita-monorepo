// reservation_insert_capped's arguments and outcomes (MESITA-4139,
// MESITA-7061: split from reservation-book.ts, whose insertCapped calls it).

/** reservation_insert_capped's arguments, all but the reference code, which
 *  each try draws. */
export type CappedInsertArgs = {
  p_consumer_id: string;
  p_place_id: string;
  p_reserved_at: string;
  p_party_size: number;
  p_notes: string | null;
  p_consumer_notify: string;
  p_confirm_notify: string;
  p_guest_first_name: string;
  p_guest_last_name: string;
  p_request_id: string | null;
  p_time_window_minutes: number;
  p_seating: string;
  p_month_start: string;
  p_cap: number | null;
  p_live_since: string;
  /** Test mode was on when the booking was made (MESITA-5921). */
  p_is_test: boolean;
  /** The guest's callback number, written in the insert (MESITA-6192); null = none. */
  p_consumer_phone: string | null;
};

export type TicketRow = { id: string } & Record<string, unknown>;

export type CappedInsertResult =
  | { kind: "created"; row: TicketRow }
  | { kind: "replay"; row: TicketRow }
  | { kind: "already_reserved"; reservationId: string | undefined }
  | { kind: "limit"; limit: number | undefined }
  /** reservation_insert_capped made the ticket, but reading it back failed:
   *  the ticket exists and is called, so it is a create (MESITA-6618). */
  | { kind: "created_unread"; reservationId: string; error: string }
  | { kind: "error"; error: string };

/** True when the insert made a new ticket, read back or not: that create
 *  keeps its daily slot (MESITA-6618). Every other outcome gives it back. */
export function madeTicket(result: CappedInsertResult): boolean {
  return result.kind === "created" || result.kind === "created_unread";
}
