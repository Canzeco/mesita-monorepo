// ONE PACKAGE FOR EVERY PLACE (MESITA-5134): the numbers the landing prints,
// in basis points. TWIN of the `cashback_defaults` seed row; a test compares
// them, and the weekly pipeline-audit compares them with the live row, so an
// Admin save the landing does not follow fails until this file does.
export const OFFER_NUMBERS = { cashbackBps: 500, welcomeBonusBps: 5000, smallBonusBps: 1000, mediumBonusBps: 1500, bigBonusBps: 5000 } as const;
