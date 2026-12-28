// The bill "Use my credits" was switched off on (MESITA-7096): a guest who
// leaves and comes back still owes the whole amount they were shown.
let offBill: string | null = null;
export const creditsOffBill = {
  get: (): string | null => offBill,
  set: (billId: string | null) => void (offBill = billId),
};
