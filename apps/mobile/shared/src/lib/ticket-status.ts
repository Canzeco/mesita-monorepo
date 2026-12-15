import { ticketStatus, type StatusColor, type TicketStatusKey, type TicketType } from "@/generated/shared/lib/ticket-catalog";

// ONE STATUS, ONE COLOUR, ON EVERY TICKET, FROM THE CATALOG (MESITA-5580),
// the web's lib/ticket-status.ts. A status box's label and colour name are
// the shared ticket catalog's (generated/shared/lib/ticket-catalog.ts); this
// file defines no word and no colour. components/status-box.tsx paints the
// five colour names.

/** A ticket's one status as a screen draws it. */
export type CatalogTicketStatus<T extends TicketType = TicketType> = {
  key: TicketStatusKey<T>;
  label: string;
  tone: StatusColor;
};

/** The catalog's row for a status key, as the box draws it. */
export function catalogStatus<T extends TicketType>(type: T, key: TicketStatusKey<T>): CatalogTicketStatus<T> {
  const row = ticketStatus(type, key);
  if (!row) throw new Error(`ticket-status: ${type} has no status ${key}`);
  return { key, label: row.label, tone: row.color };
}

/** The server's `ticket_status` when the catalog holds it for this ticket
 *  type, else what the catalog's mapper reads from the row (`fallback`): an
 *  answer from before the server sent one never draws a blank box. */
export function statusFrom<T extends TicketType>(
  type: T,
  serverKey: string | null | undefined,
  fallback: () => TicketStatusKey<T>,
): CatalogTicketStatus<T> {
  const key = serverKey && ticketStatus(type, serverKey) ? (serverKey as TicketStatusKey<T>) : fallback();
  return catalogStatus(type, key);
}
