import i18n from "@/lib/i18n/config";

import { ticketClock, type GuestBill } from "./visit";

/** "Bill to review · 4:12 left" or "Waiting for your waiter · 4:12 left", in the
 *  guest's language (MESITA-5954): "Cuenta por revisar · quedan 4:12". The
 *  time is the ticket's one clock (deadlineAt) read by the server's clock
 *  (`skewMs`, MESITA-5993), never the phone's alone; a deadline that does
 *  not parse shows no time. */
export function pendingLine(bill: GuestBill, now: number, skewMs: number): string {
  const head = i18n.t(bill.state === "sent" ? "pay.openBill.review" : bill.state === "confirming" ? "pay.confirmingPayment" : "pay.openBill.atPlace");
  const clock = ticketClock(bill.deadlineAt, skewMs, now, bill.state);
  return clock ? `${head} · ${clock.text}` : head;
}
