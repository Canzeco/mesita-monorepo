// ONE STATUS, ONE COLOUR, ON EVERY TICKET, FROM THE CATALOG (MESITA-5580;
// Pato, 2026-12-04, Genesis point 17: "do not keep two vocabularies"). A
// reservation, a visit, a voucher and a gift each stand on exactly one status
// of the shared catalog (packages/place-profile/src/lib/ticket-catalog.ts,
// Notion Docs › Tickets), and the row and the page say it in one box. This
// file defines no status word and no colour: the label and the colour name
// are the catalog's, and the colours themselves are the brand's status
// tokens (assets/brand/brand.json → globals.css, MESITA-5554).
//
// The server answers the status as `ticket_status` on every read. An answer
// from before it did (a cached read, an older function) carries none: then
// the catalog's own mapper reads the row, so the box is never blank.
//
// Red is a status colour since the catalog (it reverses MESITA-5279's "No
// red"). A plain module: no React.

import {
  ticketStatus,
  type StatusColor,
  type TicketStatusKey,
  type TicketType,
} from "@mesita/place-profile/lib/ticket-catalog";

export type StatusTone = StatusColor;

/** A ticket's one status as a screen draws it: the catalog's key, its label
 *  and its colour name. */
export type TicketStatus<T extends TicketType = TicketType> = {
  key: TicketStatusKey<T>;
  label: string;
  tone: StatusTone;
};

/** The catalog's row for a status key, as the box draws it. */
export function catalogStatus<T extends TicketType>(type: T, key: TicketStatusKey<T>): TicketStatus<T> {
  const row = ticketStatus(type, key);
  // The key is typed from the catalog, so the row is always there.
  if (!row) throw new Error(`ticket-status: ${type} has no status ${key}`);
  return { key, label: row.label, tone: row.color };
}

/** THE ONE WAY A SCREEN GETS A STATUS: the server's `ticket_status` when the
 *  catalog holds it for this ticket type, else what the catalog's mapper
 *  reads from the row (`fallback`). */
export function statusFrom<T extends TicketType>(
  type: T,
  serverKey: string | null | undefined,
  fallback: () => TicketStatusKey<T>,
): TicketStatus<T> {
  const key = serverKey && ticketStatus(type, serverKey) ? (serverKey as TicketStatusKey<T>) : fallback();
  return catalogStatus(type, key);
}

/** The box: a soft fill and its ink, 12px semibold, never wrapping. */
export const STATUS_BOX_CLASS = "inline-flex items-center rounded-md px-2 py-1 text-xs leading-none font-semibold whitespace-nowrap";

/** One brand token pair per catalog colour (written out whole: Tailwind
 *  reads class names from the source). */
export const STATUS_TONE_CLASS: Record<StatusTone, string> = {
  green: "bg-status-green text-status-green-foreground",
  amber: "bg-status-amber text-status-amber-foreground",
  blue: "bg-status-blue text-status-blue-foreground",
  grey: "bg-status-grey text-status-grey-foreground",
  red: "bg-status-red text-status-red-foreground",
};
