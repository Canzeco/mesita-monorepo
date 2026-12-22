// CAPABILITIES ON THE GUEST WEB (MESITA-7700): Admin console › Capabilities
// hides a whole product everywhere. The server says what is on in two reads,
// `place.capabilities` (consumer-place-get) and the top-level `capabilities`
// of consumer-places-list; this file reads both. A hidden product is not
// drawn (no disabled button, no "Off") and its own page answers not-found.
//
// A missing or broken answer (an older server, a failed read) is Mesita with
// no switch touched: Reservations, Payments and Premier on, Rewards off.
//
// No React here: the server reads this too. The browser's copy of the last
// answer is lib/use-capabilities.ts.

export type Capabilities = {
  reservations: boolean;
  payments: boolean;
  premier: boolean;
  /** Designed, not built: nothing on the web reads it yet. */
  card: boolean;
  rewards: boolean;
};

export const CAPABILITY_DEFAULTS: Readonly<Capabilities> = {
  reservations: true,
  payments: true,
  premier: true,
  card: false,
  rewards: false,
};

const NAMES = Object.keys(CAPABILITY_DEFAULTS) as (keyof Capabilities)[];

/** A read's `capabilities` as every state: a boolean it sent, else the default. */
export function capabilitiesFrom(raw: unknown): Capabilities {
  const sent = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out = { ...CAPABILITY_DEFAULTS };
  for (const name of NAMES) {
    if (typeof sent[name] === "boolean") out[name] = sent[name];
  }
  return out;
}

/** What is on, as a place read said it: the consumer-place-get row or the
 *  screen shape made from it (lib/load-place.ts carries it over). */
export function placeCapabilities(place: unknown): Capabilities {
  return capabilitiesFrom((place as { capabilities?: unknown } | null | undefined)?.capabilities);
}

/** The row fields a hidden product draws from. */
type ProductFields = {
  boost_tier?: number | null;
  ad?: true;
  reservations_enabled?: boolean | null;
  vouchers_up_to_pct?: number | null;
  mesita_pay?: boolean;
  vouchers_on_sale?: boolean;
  offers?: unknown;
};

/** A list row with every hidden product taken off it. The server already
 *  answers such rows blank; this holds for an answer that did not. */
export function withoutHiddenProducts<T extends ProductFields>(row: T, caps: Capabilities): T {
  if (caps.reservations && caps.payments && caps.premier) return row;
  const out = { ...row };
  if (!caps.reservations) out.reservations_enabled = false;
  if (!caps.payments) {
    out.offers = null;
    out.vouchers_on_sale = false;
    out.vouchers_up_to_pct = null;
    out.mesita_pay = false;
  }
  if (!caps.premier) {
    out.boost_tier = 0;
    delete out.ad;
  }
  return out;
}
