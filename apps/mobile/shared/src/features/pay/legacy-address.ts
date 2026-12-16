import type { Href } from "expo-router";

// THE OLD PAY ADDRESSES (MESITA-6292, the deleted web guest app's legacy-redirects.ts rows for
// /pay and /wallet, MESITA-5443): a link that still carries one of these
// query words opens the screen it meant, over Pay.
//
//   ?gift=<token>    a friend's gift link      → /pay/gift/<token>
//   ?place=<id>      a place's Loyalty Card    → /wallet/place/<id>
//   ?payment=<id>    a payment's receipt       → /tickets/receipt?id=<id>
//   ?tab=prepay|pay  that tile's list          → /pay/places?door=<tab>
//   ?tab=<id>        a bill                    → /pay/code?billId=<id>

const ROW_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GIFT_TOKEN = /^[A-Za-z0-9_-]{1,64}$/;

export type LegacyPayParams = { gift?: string; place?: string; payment?: string; tab?: string };

/** Where an old Pay address goes, or null when it carries none (or a
 *  malformed id: the web's rows matched only a row id or a token). */
export function legacyPayTarget(p: LegacyPayParams): Href | null {
  if (p.gift && GIFT_TOKEN.test(p.gift)) return { pathname: "/pay/gift/[token]", params: { token: p.gift } };
  if (p.place && ROW_ID.test(p.place)) return { pathname: "/wallet/place/[id]", params: { id: p.place } };
  if (p.payment && ROW_ID.test(p.payment)) return { pathname: "/tickets/receipt", params: { id: p.payment } };
  if (p.tab === "prepay" || p.tab === "pay") return { pathname: "/pay/places", params: { door: p.tab } };
  if (p.tab && ROW_ID.test(p.tab)) return { pathname: "/pay/code", params: { billId: p.tab } };
  return null;
}
