// Admin › Pricing's pure helpers (MESITA-6354): the answer's shape, reading
// a typed amount, and the bonus a percent gives. The server judges every
// save again; these only keep the Save button honest.

export type PricedVoucher = "voucher_200" | "voucher_1000" | "voucher_5000";
export const PRICED_VOUCHERS: readonly PricedVoucher[] = ["voucher_200", "voucher_1000", "voucher_5000"];
export const VOUCHER_NAME: Record<PricedVoucher, string> = { voucher_200: "Small", voucher_1000: "Medium", voucher_5000: "Big" };

export type CountryPrices = { default: number } & Record<string, number>;
export type PlatformKey = "place_create_cents" | "premier_pro_cents" | "premier_max_cents";
export const PLATFORM_KEYS: readonly PlatformKey[] = ["place_create_cents", "premier_pro_cents", "premier_max_cents"];

export type Pricing = {
  currencies: { code: string; country: string }[];
  vouchers: { prices: Record<string, Record<PricedVoucher, number>>; bonus_bps: Record<PricedVoucher, number> };
  voucher_stamp: string;
  fee_bps: number;
  bonus_wait_sec: number;
  platform: Record<PlatformKey, CountryPrices>;
  platform_stamp: string;
  platform_updated_at: string | null;
  credit_line_sizes_usd_cents: number[];
  limits: {
    bonus_max_bps: number;
    voucher_price_max_cents: number;
    voucher_price_min_cents: Record<string, number>;
    platform_price_min_cents: number;
    platform_price_max_cents: number;
  };
};

/** An amount as typed ("1,000", "1000.50", "$5") in hundredths, or null.
 *  Plain digits, thousands commas, at most two decimals. */
export function toCents(s: string): number | null {
  const t = s.replace(/[$\s]/g, "").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/** Hundredths as the box shows them: "1000" or "1000.50". */
export function centsText(c: number): string {
  return c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2);
}

/** A percent as typed ("15", "12.5", "15 %") in basis points, or null. */
export function toBps(s: string): number | null {
  const t = s.replace("%", "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

export function pctText(bps: number): string {
  return bps % 100 === 0 ? String(bps / 100) : (bps / 100).toFixed(2);
}

/** The bonus a price earns at a rate: the server's own rounding (down). */
export function bonusCents(priceCents: number, bonusBps: number): number {
  return Math.floor((priceCents * bonusBps) / 10000);
}

/** Every country a price can be set for (MESITA-6375): the 249 ISO 3166-1
 *  alpha-2 codes, plus XK (Kosovo), which Google's addresses use. TWIN of
 *  COUNTRY_CODES in supabase/functions/_shared/pricing/platform-prices.ts. */
export const COUNTRY_CODES: ReadonlySet<string> = new Set(
  ("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
    "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
    "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
    "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT " +
    "MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
    "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG " +
    "UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW").split(" "),
);

/** A country code as typed, upper case, when it is a real country (on the
 *  list above), else null: "ZZ", "UK" and "EU" are not. */
export function toCountry(s: string): string | null {
  const t = s.trim().toUpperCase();
  return COUNTRY_CODES.has(t) ? t : null;
}

/** The price in a country: its own, else every other country's. */
export function priceIn(p: CountryPrices, country: string): number {
  return country !== "default" && typeof p[country] === "number" ? p[country] : p.default;
}

/** Premier Pro must cost less than Premier Max in every country, or the
 *  Pro-to-Max upgrade breaks there (MESITA-6375). The first country broken
 *  in a sentence, or null. TWIN of premierOrderBroken on the server. */
export function premierOrderBroken(pro: CountryPrices, max: CountryPrices): string | null {
  const countries = [...new Set([...Object.keys(pro), ...Object.keys(max)])].filter((k) => k !== "default").sort();
  for (const cc of ["default", ...countries]) {
    const p = priceIn(pro, cc);
    const m = priceIn(max, cc);
    if (p >= m) {
      const where = cc === "default" ? "every other country" : cc;
      return `Premier Pro must cost less than Premier Max (${where}: Pro US$${(p / 100).toFixed(2)}, Max US$${(m / 100).toFixed(2)}).`;
    }
  }
  return null;
}

/** What a country-price save changes, one line each, as was → now
 *  (MESITA-6375): a new country, a removed one, a changed price. */
export function countryChanges(was: CountryPrices, now: CountryPrices, money: (c: number) => string, name: (cc: string) => string): string[] {
  const out: string[] = [];
  if (was.default !== now.default) out.push(`Every other country: ${money(was.default)} → ${money(now.default)}`);
  const keys = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((k) => k !== "default");
  keys.sort((a, b) => name(a).localeCompare(name(b)));
  for (const cc of keys) {
    const a = was[cc];
    const b = now[cc];
    if (a === b) continue;
    if (a === undefined) out.push(`${name(cc)}: new, ${money(b)}`);
    else if (b === undefined) out.push(`${name(cc)}: ${money(a)} → removed (every other country's price)`);
    else out.push(`${name(cc)}: ${money(a)} → ${money(b)}`);
  }
  return out;
}

/** Country names for the codes Mesita knows; any other code shows itself. */
export function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
