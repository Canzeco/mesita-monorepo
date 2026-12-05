import i18n from "@/lib/i18n/config";

import type { GuestBill } from "./visit";

/** "Bill to review · 4:12 left" or "Pay at the place · 4:12 left", in the
 *  guest's language (MESITA-5954): "Cuenta por revisar · quedan 4:12". */
export function pendingLine(bill: GuestBill, now: number): string {
  const secs = Math.max(0, Math.ceil((Date.parse(bill.expiresAt) - now) / 1000));
  const left = i18n.t("pay.openBill.left", { time: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` });
  return `${i18n.t(bill.state === "sent" ? "pay.openBill.review" : "pay.openBill.atPlace")} · ${left}`;
}
