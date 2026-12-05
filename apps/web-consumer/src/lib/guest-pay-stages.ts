// THE GUEST'S PAY STEPS (Pato, 2026-11-23, MESITA-4813: "Yes, cut to three"):
// QR · Bill · Payment · Receipt (MESITA-4889; Payment, the waiter's word, MESITA-4928), drawn by the strip at the bottom of every
// screen of the ticket (MESITA-4600). Pick, the Pay tab's list, is step 0 and
// wears no strip (MESITA-4635). Bill · Method · Pay · Receipt until then.

// The names are catalog keys (MESITA-5954), read in the guest's language as
// the gift strip's are (MESITA-5953): "Cuenta", "Pago", "Recibo". "QR" is the
// same word everywhere and stays literal.
export const STRIP_STEP_KEYS = ["QR", "pay.strip.bill", "pay.strip.payment", "pay.strip.receipt"] as const;
export type StripAt = 1 | 2 | 3 | 4 | "done";
