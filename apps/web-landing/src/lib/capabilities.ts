// CAPABILITIES ON THE GUEST WEB (MESITA-7700): Admin console › Capabilities
// hides a whole product everywhere. The server says what is on in three reads:
// `place.capabilities` (consumer-place-get), the top-level `capabilities` of
// consumer-places-list, and public-capabilities-get for a page that reads no
// place (lib/site-capabilities.ts). A hidden product is not drawn (no
// disabled button, no "Off") and a page that starts something of it answers
// not-found. The names and defaults are the place package's.
//
// A missing or broken answer (an older server, a failed read) is Mesita with
// no switch touched: Reservations, Payments and Premier on, Rewards off.
//
// No React here: the server reads this too. The browser's copy of the last
// answer is lib/use-capabilities.ts.

import {
  capabilitiesFrom,
  CAPABILITY_DEFAULTS,
  CAPABILITY_NAMES,
  type Capabilities,
} from "@mesita/place-profile/capabilities";

export { capabilitiesFrom, CAPABILITY_DEFAULTS, CAPABILITY_NAMES };
export type { Capabilities };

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
