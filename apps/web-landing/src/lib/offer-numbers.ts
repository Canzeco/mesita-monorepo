// ONE PACKAGE FOR EVERY PLACE (MESITA-5134): the numbers the landing prints,
// in basis points. TWIN of the `cashback_defaults` seed row; a test compares
// them, and the weekly pipeline-audit compares them with the live row, so an
// Admin save the landing does not follow fails until this file does.
// CASHBACK OFF IN THE MVP (MESITA-5145): no cashback number; the landing
// promises none. The seed's returning_bps stays, unprinted.
// VOUCHER PRICES (MESITA-5551, MESITA-6129): Admin edits them, so the landing
// reads them here: a price in pesos is baseMxn times the voucher's multiplier
// (cashback_defaults.voucher_base_cents->mxn / 100 and the four *_price_mult).
// NO WELCOME IN THE MVP (MESITA-6212): the landing prints no Welcome row or
// sentence; welcomeBonusBps and welcomeMult stay only as the seed's twins,
// read by offer-package.test.ts and pipeline-audit, never printed.
// NO MEDIUM IN THE MVP EITHER (MESITA-6667): two vouchers sell, Small and
// Big; mediumBonusBps and mediumMult stay as twins, never printed.
export const OFFER_NUMBERS = {
  welcomeBonusBps: 5000,
  smallBonusBps: 1000,
  mediumBonusBps: 2000,
  bigBonusBps: 2000,
  baseMxn: 200,
  welcomeMult: 1,
  smallMult: 1,
  mediumMult: 5,
  bigMult: 10,
} as const;
