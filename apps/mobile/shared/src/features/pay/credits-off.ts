// The bill "Use my credits" was switched off on (MESITA-7096): a guest who
// leaves and comes back still owes the whole amount they were shown.
let offBill: string | null = null;
export const creditsOffBill = {
  get: (): string | null => offBill,
  set: (billId: string | null) => void (offBill = billId),
};

/** THE BILL THE GUEST WENT TO PAY THEIR WAITER (MESITA-8096), as their phone
 *  showed it: leaving Pay Bill and coming back keeps the same amount. */
export interface WentToTable {
  billId: string;
  total: number;
  credits: number;
}
let went: WentToTable | null = null;
export const wentToTable = {
  get: (): WentToTable | null => went,
  set: (next: WentToTable | null) => void (went = next),
};
