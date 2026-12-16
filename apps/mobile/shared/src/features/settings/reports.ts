import { z } from "zod";

import { callEdge } from "@/lib/edge";

/** consumer-report-send's longest note. */
export const REPORT_NOTE_MAX = 1000;

/** A visit or a voucher the place would not take credits on. */
export type CreditsTicket = { type: "visit" | "voucher"; id: string };

/** FEEDBACK, OR A PLACE THAT DID NOT TAKE CREDITS (`consumer-report-send`,
 *  MESITA-7148): it lands on Admin › Reports and changes nothing by itself.
 *  With a ticket it is about that ticket's place, and the note is optional. */
export function sendReport(note: string, ticket: CreditsTicket | null): Promise<unknown> {
  const words = note.trim();
  const body = ticket
    ? { category: "credits_not_accepted", ticket_type: ticket.type, ticket_id: ticket.id, ...(words ? { note: words } : {}) }
    : { category: "feedback", note: words };
  return callEdge("consumer-report-send", body, z.object({ ok: z.literal(true) }));
}
