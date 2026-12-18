// The voucher sizes the Logs cards read. A plain module: actions.ts is
// "use server" and may export only async functions. The package's rules and
// the price readers left with the voucher catalog and Prepay preview cards
// (MESITA-7308, MESITA-7319, MESITA-7334).

/** MESITA-5138: the sizes Admin › Offers' voucher sales table and dispute
 *  alert read. `welcome` is only for old sales (no Welcome in the MVP,
 *  MESITA-6212); VOUCHER_SIZES are the sizes on sale. */
export type VoucherSize = "welcome" | "small" | "medium" | "big";
export const VOUCHER_SIZES: readonly VoucherSize[] = ["small", "medium", "big"];
