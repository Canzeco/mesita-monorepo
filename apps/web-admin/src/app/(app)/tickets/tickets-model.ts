/** Tickets' lists, in the order of its pills (Pato, 2026-12-18, MESITA-7412).
 *  Reservations are their own read and table (ReservationsTable). */
export const TICKET_TABS = [
  { key: "views", label: "Clicks" },
  { key: "likes", label: "Likes" },
  { key: "visits", label: "Visits" },
  { key: "reservations", label: "Reservations" },
  { key: "vouchers", label: "Vouchers" },
  { key: "gifts", label: "Gifts" },
  { key: "payouts", label: "Payouts" },
] as const;

export type TicketTab = (typeof TICKET_TABS)[number]["key"];
export type TicketList = Exclude<TicketTab, "reservations">;

/** One row as admin-tickets-list returns it; a field its list does not have is absent. */
export type TicketRow = {
  id: string;
  at: string | null;
  place: { id: string; name: string } | null;
  guest?: string;
  other?: string | null;
  status?: string | null;
  amount_cents?: number;
  tip_cents?: number;
  bonus_cents?: number;
  currency?: string;
  voucher?: string | null;
  bank?: string | null;
  arrives?: string | null;
};

/** The server's cursor, sent back as it came. */
export type TicketCursor = string | { at: string; id: string };

export type TicketPage = { rows: TicketRow[]; next: TicketCursor | null; incomplete: boolean };
