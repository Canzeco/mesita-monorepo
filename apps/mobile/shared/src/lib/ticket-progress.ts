import { ticketStatus, type TicketStatusKey, type TicketType } from "@/generated/shared/lib/ticket-catalog";

// ONE PROGRESS BAR ON EVERY TICKET (Pato, 2026-12-16, MESITA-7141; it brings
// back what MESITA-6805 took off). Each type has one short road; the ticket's
// status, from the catalog, says how far along it is. A ticket that ended
// another way keeps the steps it passed and says its own ending in the next
// one, in that ending's colour, with nothing after it.

/** The road of each type when all goes well. The words stay English, as the
 *  statuses they are. */
const ROAD = {
  reservation: ["Requested", "Calling", "Confirmed", "Completed"],
  visit: ["Scanned", "Bill", "Completed"],
  voucher: ["Processing", "Paid", "Completed"],
  gift: ["Sent", "Received"],
  bid: ["Sent", "Accepted", "Completed"],
  refund: ["Pending", "Processing", "Sent", "Completed"],
} as const satisfies Record<TicketType, readonly string[]>;

/** The step each status stands on. `ends`: it replaces that step. */
type Stop = { at: number; ends?: true };
const STOPS: { [T in TicketType]: Record<TicketStatusKey<T>, Stop> } = {
  reservation: {
    pending: { at: 0 },
    calling: { at: 1 },
    confirmed: { at: 2 },
    completed: { at: 3 },
    declined: { at: 2, ends: true },
    expired: { at: 1, ends: true },
    cancelled: { at: 1, ends: true },
  },
  visit: { in_progress: { at: 1 }, completed: { at: 2 }, cancelled: { at: 2, ends: true } },
  voucher: {
    processing: { at: 0 },
    paid_bonus_pending: { at: 1 },
    completed: { at: 2 },
    failed: { at: 1, ends: true },
    disputed: { at: 2, ends: true },
    refunded: { at: 2, ends: true },
  },
  gift: { sent: { at: 0 }, received: { at: 1 }, taken_back: { at: 1, ends: true } },
  bid: {
    live: { at: 0 },
    paid_bonus_pending: { at: 1 },
    completed: { at: 2 },
    disputed: { at: 2, ends: true },
    refunded: { at: 2, ends: true },
    expired: { at: 1, ends: true },
    cancelled: { at: 1, ends: true },
    failed: { at: 1, ends: true },
    taken: { at: 1, ends: true },
  },
  // MESITA-7131. The restaurant paid from Processing on; a missing bank account
  // and a payout staff look at stand there, in their own colour.
  refund: {
    waiting: { at: 0 },
    // MESITA-7180: the road stops there.
    not_recovered: { at: 1, ends: true },
    clearing: { at: 1 },
    needs_bank: { at: 1 },
    ready: { at: 1 },
    problem: { at: 1 },
    on_its_way: { at: 2 },
    paid: { at: 3 },
  },
};

/** A ticket's bar, from its type and its catalog status. Null for a status
 *  nobody has read yet, or one this type does not have. */
export function ticketProgress<T extends TicketType>(type: T, key: string | null | undefined) {
  const row = key ? ticketStatus(type, key) : null;
  const stop = row ? (STOPS[type] as Record<string, Stop>)[row.key] : undefined;
  if (!row || !stop) return null;
  const road = ROAD[type];
  const steps = stop.ends ? road.map((step, i) => (i < stop.at ? step : i === stop.at ? row.label : "")) : road;
  return { steps, at: stop.at, tone: row.color, ended: stop.ends === true };
}
