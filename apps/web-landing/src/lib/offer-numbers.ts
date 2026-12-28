// ONE PACKAGE FOR EVERY PLACE (MESITA-5134): the landing's copy of the offer
// numbers, in basis points. No page prints them since MESITA-7741. TWIN of
// the `cashback_defaults` seed row; a test compares them, and the weekly pipeline-audit compares them with the live row, so an
// Admin save the landing does not follow fails until this file does.
// CASHBACK OFF IN THE MVP (MESITA-5145): no cashback number; the landing
// promises none. The seed's returning_bps stays, unprinted.
// VOUCHER PRICES (MESITA-5551, MESITA-6129): Admin edits them. Small's and
// Big's price in pesos is baseMxn times the voucher's multiplier
// (cashback_defaults.voucher_base_cents->mxn / 100 and the *_price_mult).
// THREE VOUCHERS SELL (MESITA-8092): Small MX$200 +5%, Medium MX$500 +10%,
// Big MX$2,000 +20%. Medium's price is mediumMxn, typed, the twin of
// cashback_defaults.voucher_prices_cents->mxn->voucher_1000 / 100: MX$500 is
// 2.5 times Small, and a multiplier is a whole number. mediumMult prices
// nothing; it stays as the twin of medium_price_mult, a number the row keeps
// for its ladder CHECK, read by offer-package.test.ts and pipeline-audit.
export const OFFER_NUMBERS = {
  smallBonusBps: 500,
  mediumBonusBps: 1000,
  bigBonusBps: 2000,
  baseMxn: 200,
  mediumMxn: 500,
  smallMult: 1,
  mediumMult: 5,
  bigMult: 10,
} as const;
