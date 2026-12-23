// ONE PACKAGE FOR EVERY PLACE (MESITA-5134): the landing's copy of the offer
// numbers, in basis points. No page prints them since MESITA-7741. TWIN of
// the `cashback_defaults` seed row; a test compares them, and the weekly pipeline-audit compares them with the live row, so an
// Admin save the landing does not follow fails until this file does.
// CASHBACK OFF IN THE MVP (MESITA-5145): no cashback number; the landing
// promises none. The seed's returning_bps stays, unprinted.
// VOUCHER PRICES (MESITA-5551, MESITA-6129): Admin edits them. A price in
// pesos is baseMxn times the voucher's multiplier
// (cashback_defaults.voucher_base_cents->mxn / 100 and the three *_price_mult).
// NO MEDIUM IN THE MVP (MESITA-6667): two vouchers sell, Small and
// Big; mediumBonusBps and mediumMult stay only as
// the seed's twins, read by offer-package.test.ts and pipeline-audit, never
// printed.
export const OFFER_NUMBERS = {
  smallBonusBps: 1000,
  mediumBonusBps: 2000,
  bigBonusBps: 2000,
  baseMxn: 200,
  smallMult: 1,
  mediumMult: 5,
  bigMult: 10,
} as const;
