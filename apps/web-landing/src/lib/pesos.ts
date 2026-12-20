// Pesos on the web are a label (MESITA-7534): Mesita charges US dollars and
// Stripe's page converts. These say who sees pesos and about how many.

const MEXICO_ZONES = new Set(
  ["Mexico_City", "Monterrey", "Cancun", "Merida", "Tijuana", "Chihuahua", "Ciudad_Juarez", "Ojinaga", "Matamoros", "Mazatlan", "Hermosillo", "Bahia_Banderas", "Ensenada", "Santa_Isabel"].map((z) => `America/${z}`),
);

/** The visitor's clock is in Mexico: Stripe offers pesos by where the payer
 *  is, not by where the place is. */
export function inMexico(): boolean {
  return MEXICO_ZONES.has(Intl.DateTimeFormat().resolvedOptions().timeZone);
}

/** US cents as about how many pesos: up to the next ten, so Stripe's own
 *  amount rarely reads higher. */
export function pesosAbout(usdCents: number, pesosPerUsd: number): number {
  return Math.ceil((usdCents * pesosPerUsd) / 1000) * 10;
}
