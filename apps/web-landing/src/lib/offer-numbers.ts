// ONE PACKAGE FOR EVERY PLACE (MESITA-5134): the numbers the landing prints,
// in basis points. TWIN of the `cashback_defaults` seed row; a test compares
// them, and the weekly pipeline-audit compares them with the live row, so an
// Admin save the landing does not follow fails until this file does.
// CASHBACK OFF IN THE MVP (MESITA-5145): no cashback number; the landing
// promises none. The seed's returning_bps stays, unprinted.
export const OFFER_NUMBERS = { welcomeBonusBps: 5000, smallBonusBps: 1000, mediumBonusBps: 1500, bigBonusBps: 5000 } as const;
