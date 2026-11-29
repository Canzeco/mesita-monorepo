// The Pay Bill offer (MESITA-5145). ONE source, TWO copies: this file and
// packages/place-profile/src/bill-offer.ts are byte-identical; `deno task
// sync-shared` copies, money-twins.test.ts and `sync-shared:check` refuse
// drift. It imports nothing, so it compiles under Deno, the package's
// TypeScript and the phone alike.
//
// On the guest's Payment view, once the bill is known and before Pay, one
// optional box offers a voucher that covers what is left to pay (the bill
// before tip, minus spendable credit; the tip is never paid with credit):
//   - the smallest voucher on sale whose price covers the remainder, but only
//     when that price is at most 2x the remainder;
//   - never Big (voucher_5000), never VIP;
//   - when Welcome and Small both cover (both the base price), Welcome wins
//     while the guest has not used it here, else Small.
// Why the cap: the guest was going to pay this bill anyway, so every bonus
// here is a discount on a sale the place already had (independent CEO
// review, finding 1). If the buy door refuses the pick with place_cap or
// welcome_first, the box tries the next larger voucher once
// (retryBillOffer), under the same rules; otherwise it hides.

/** A voucher key as the catalog names it (money-state's MoneyVoucherKey). */
export type BillOfferKey = "voucher_welcome" | "voucher_200" | "voucher_1000" | "voucher_5000" | "voucher_vip";

/** One catalog line as the place's money state carries it. */
export type BillOfferLine = { price_cents: number; bonus_cents: number; bonus_after_sec?: number };

export type BillOfferInput = {
  /** What is left to pay: the bill before tip minus spendable credit. */
  remainderCents: number;
  /** The place's catalog, in its currency. */
  catalog: Partial<Record<BillOfferKey, BillOfferLine>>;
  /** The vouchers this guest can buy here now. */
  sell: readonly string[];
  /** This guest's Welcome at this place is used (or bought). */
  welcomeUsed: boolean;
  /** Keys the box must not offer (a refused pick, on the retry). */
  exclude?: readonly string[];
};

/** The box's numbers: the voucher, its price, the part that pays this bill,
 *  what stays at the place, and the bonus with its wait. */
export type BillOffer = {
  voucher: BillOfferKey;
  price_cents: number;
  to_bill_cents: number;
  left_cents: number;
  bonus_cents: number;
  bonus_after_sec: number;
};

/** The bill box never offers these (Big: a +50 % discount on a sale the
 *  place already had; VIP: off sale). */
export const BILL_OFFER_NEVER: readonly BillOfferKey[] = ["voucher_5000", "voucher_vip"];

/** The most a pick may cost, as a multiple of what is left to pay. */
export const BILL_OFFER_MAX_MULTIPLE = 2;

/** The bonus wait when a line does not carry one (3 hours). */
const BONUS_WAIT_SEC = 3 * 60 * 60;

/** The order among equal prices: Welcome before Small. */
const TIE_ORDER: readonly BillOfferKey[] = ["voucher_welcome", "voucher_200", "voucher_1000"];

/** The voucher the Pay Bill box offers, or null for no box. Pure. */
export function pickBillOffer(input: BillOfferInput): BillOffer | null {
  const remainder = Math.floor(input.remainderCents);
  if (!Number.isFinite(remainder) || remainder <= 0) return null;
  const exclude = new Set(input.exclude ?? []);
  let best: { key: BillOfferKey; line: BillOfferLine } | null = null;
  for (const key of TIE_ORDER) {
    if (!input.sell.includes(key) || exclude.has(key)) continue;
    if ((BILL_OFFER_NEVER as readonly string[]).includes(key)) continue;
    if (key === "voucher_welcome" && input.welcomeUsed) continue;
    const line = input.catalog[key];
    if (!line || line.price_cents <= 0) continue;
    if (line.price_cents < remainder || line.price_cents > remainder * BILL_OFFER_MAX_MULTIPLE) continue;
    // Strictly smaller wins, so an equal price keeps the earlier key (Welcome).
    if (!best || line.price_cents < best.line.price_cents) best = { key, line };
  }
  if (!best) return null;
  return {
    voucher: best.key,
    price_cents: best.line.price_cents,
    to_bill_cents: remainder,
    left_cents: best.line.price_cents - remainder,
    bonus_cents: best.line.bonus_cents,
    bonus_after_sec: best.line.bonus_after_sec ?? BONUS_WAIT_SEC,
  };
}

/** The one retry after the buy door refused `refused` (place_cap or
 *  welcome_first): the next larger voucher, under the same rules (at most
 *  2x what is left, never Big), or null to hide the box. Pure. */
export function retryBillOffer(input: BillOfferInput, refused: BillOfferKey): BillOffer | null {
  const refusedPrice = input.catalog[refused]?.price_cents ?? 0;
  const notLarger = TIE_ORDER.filter((k) => k === refused || (input.catalog[k]?.price_cents ?? 0) <= refusedPrice);
  return pickBillOffer({ ...input, exclude: [...(input.exclude ?? []), ...notLarger] });
}

// ── The buy's request_id: a UUIDv5 ─────────────────────────────────────────

/** Mesita's namespace for the Pay Bill offer's request ids (a fixed v4). */
export const BILL_OFFER_NAMESPACE = "6f1c5a52-3e0b-4d7e-9b51-3c2f8a9d4e17";

/** The Pay Bill offer's buy request_id: a UUIDv5 of the bill id, the
 *  voucher key, the card id and the attempt number, so a double tap buys
 *  once and a retry after a final failure (declined, cancelled; the attempt
 *  goes up) or with another card is a new purchase. The buy door accepts
 *  only UUIDs. Pure and synchronous (its own SHA-1: the phone has no
 *  crypto.subtle). */
export function billOfferRequestId(args: { billId: string; voucher: string; cardId: string; attempt: number }): string {
  return uuidV5(BILL_OFFER_NAMESPACE, `${args.billId}:${args.voucher}:${args.cardId}:${Math.max(0, Math.floor(args.attempt))}`);
}

/** RFC 4122 version-5 UUID of `name` in `namespace`. Pure. */
export function uuidV5(namespace: string, name: string): string {
  const hex = namespace.replace(/-/g, "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) throw new Error("uuidV5: bad namespace");
  const ns: number[] = [];
  for (let i = 0; i < 32; i += 2) ns.push(parseInt(hex.slice(i, i + 2), 16));
  const bytes = sha1([...ns, ...utf8(name)]);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const h = bytes.slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

function utf8(s: string): number[] {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else {
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
  }
  return out;
}

function sha1(msg: number[]): number[] {
  const bytes = [...msg, 0x80];
  while (bytes.length % 64 !== 56) bytes.push(0);
  const bits = msg.length * 8;
  const hi = Math.floor(bits / 0x100000000);
  for (const word of [hi, bits >>> 0]) bytes.push((word >>> 24) & 255, (word >>> 16) & 255, (word >>> 8) & 255, word & 255);
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Array<number>(80);
  const rotl = (x: number, n: number) => (x << n) | (x >>> (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = (bytes[off + 4 * i] << 24) | (bytes[off + 4 * i + 1] << 16) | (bytes[off + 4 * i + 2] << 8) | bytes[off + 4 * i + 3];
    }
    for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f: number, k: number;
      if (i < 20) [f, k] = [(b & c) | (~b & d), 0x5a827999];
      else if (i < 40) [f, k] = [b ^ c ^ d, 0x6ed9eba1];
      else if (i < 60) [f, k] = [(b & c) | (b & d) | (c & d), 0x8f1bbcdc];
      else [f, k] = [b ^ c ^ d, 0xca62c1d6];
      const t = (rotl(a, 5) + f + e + k + w[i]) | 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = t;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }
  const out: number[] = [];
  for (const h of [h0, h1, h2, h3, h4]) out.push((h >>> 24) & 255, (h >>> 16) & 255, (h >>> 8) & 255, h & 255);
  return out;
}
