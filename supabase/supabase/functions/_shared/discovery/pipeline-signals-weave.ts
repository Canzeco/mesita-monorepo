// The order's parts (MESITA-4454, MESITA-5170, MESITA-7432; feed-order.ts puts
// them together): the weave of Premier slots, the keyed shuffle, the cut on a weave boundary and the two rank
// modes. Split from pipeline-signals.ts (MESITA-7049).

// ── The weave and the shuffle (MESITA-4454) ─────────────────────────────────

/**
 * THE WEAVE (MESITA-7432): regular places best first, and one Premier slot
 * after every `every` of them. The slot goes to the best unseen place by
 * score × Premier when that place is Premier; when a regular place wins it,
 * the slot holds the next regular place, so no page is short. A place appears
 * once. `every` 0 = no slots. `weaves` cuts the order in pages of `batch`,
 * slots included; the last one is shorter.
 */
export function weaveFeed(
  regular: readonly string[],
  slotted: readonly string[],
  premier: ReadonlySet<string>,
  every: number,
  batch: number,
): { order: string[]; adIds: string[]; weaves: number[] } {
  const n = Number.isFinite(every) ? Math.floor(every) : 0;
  const size = Number.isFinite(batch) && batch >= 1 ? Math.floor(batch) : 1;
  const seen = new Set<string>();
  const order: string[] = [];
  const adIds: string[] = [];
  let at = 0;
  let adAt = 0;
  let sinceSlot = 0;
  for (;;) {
    if (n > 0 && sinceSlot >= n) {
      sinceSlot = 0;
      while (adAt < slotted.length && seen.has(slotted[adAt])) adAt++;
      const best = slotted[adAt];
      if (best !== undefined && premier.has(best)) {
        seen.add(best);
        order.push(best);
        adIds.push(best);
        continue;
      }
      // A regular place won the slot: it is the next regular place.
      sinceSlot = -1;
    }
    while (at < regular.length && seen.has(regular[at])) at++;
    if (at >= regular.length) break;
    seen.add(regular[at]);
    order.push(regular[at]);
    sinceSlot++;
  }
  const weaves: number[] = [];
  for (let i = 0; i < order.length; i += size) weaves.push(Math.min(size, order.length - i));
  return { order, adIds, weaves };
}

/** A keyed uniform in (0, 1) from (seed, id): FNV-1a over the id, mixed
 *  with the seed, then a murmur3 finalizer. Same seed and id → same draw,
 *  whatever else is in the list (M-b). */
function keyedUniform(seed: number, id: string): number {
  let h = (0x811c9dc5 ^ (seed >>> 0)) >>> 0;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= seed >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return ((h >>> 0) + 0.5) / 4294967296;
}

/**
 * THE SHUFFLE (MESITA-4454): the first `pageSize` ids are drawn again with
 * weight 1 ÷ rank^(1/T) (Plackett–Luce by the Gumbel trick), the noise keyed by hash(seed, id) so a place keeps its
 * draw when another enters the page (M-b); the ids after `pageSize` keep
 * their order. Home calls it once per weave group (`shuffleWeaves`,
 * MESITA-5170). T ≤ 0 is the identity. Every seed is valid, 0 included.
 */
export function cutAndShuffle(
  order: readonly string[],
  pageSize: number,
  temperature: number,
  seed: number,
): string[] {
  const n = Math.max(0, Math.floor(Number.isFinite(pageSize) ? pageSize : 0));
  if (!(Number.isFinite(temperature) && temperature > 0) || n < 2 || order.length < 2) return [...order];
  const head = order.slice(0, n);
  const tail = order.slice(n);
  const shuffled = head
    .map((id, i) => {
      const u = keyedUniform(seed, id);
      return { id, key: -Math.log(i + 1) / temperature - Math.log(-Math.log(u)) };
    })
    .sort((a, b) => b.key - a.key || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((x) => x.id);
  return [...shuffled, ...tail];
}

/** Salt for the Premier slots, so their draw is not tied to the regular one. */
const AD_SALT = 0x9e3779b9;

/**
 * A NEW FEED ON EVERY RELOAD (MESITA-5170, Pato: "after each new RELOAD, a
 * new feed must be generated"). Each page is shuffled in place by Temperature:
 * its regular places among the regular positions, its Premier places among the
 * Premier slots, so the spacing holds. On the first page the places in `seen`
 * go last, whatever the Temperature. Temperature 0 = no shuffle.
 */
export function shuffleWeaves(args: {
  order: readonly string[];
  weaves: readonly number[];
  adSlot: ReadonlySet<string>;
  seen: ReadonlySet<string>;
  temperature: number;
  seed: number;
}): string[] {
  const { order, adSlot, seen, temperature, seed } = args;
  const out = [...order];
  const salt = (seed ^ AD_SALT) >>> 0;
  let start = 0;
  // A remainder past the listed weaves is its own page.
  for (const len of [...args.weaves, order.length]) {
    const end = Math.min(order.length, start + Math.max(0, Math.floor(len)));
    const regular: number[] = [];
    const slots: number[] = [];
    for (let p = start; p < end; p++) (adSlot.has(order[p]) ? slots : regular).push(p);
    const groups = start === 0
      ? [regular.filter((p) => !seen.has(order[p])), regular.filter((p) => seen.has(order[p]))]
      : [regular];
    const ids = groups.flatMap((g) => cutAndShuffle(g.map((p) => order[p]), g.length, temperature, seed));
    regular.forEach((p, i) => (out[p] = ids[i]));
    const ads = cutAndShuffle(slots.map((p) => order[p]), slots.length, temperature, salt);
    slots.forEach((p, i) => (out[p] = ads[i]));
    start = end;
  }
  return out;
}

/** Cut a woven order at `cap` on a weave boundary (MESITA-5170): whole weaves
 *  only, except weave 0, which is always kept (cut inside it only when it
 *  alone is longer than `cap`). Returns the kept order and weave lengths. */
export function cutAtWeave(
  order: readonly string[],
  weaves: readonly number[],
  cap: number,
): { order: string[]; weaves: number[] } {
  if (order.length <= cap) return { order: [...order], weaves: [...weaves] };
  const kept: number[] = [];
  let total = 0;
  for (const len of weaves) {
    if (kept.length > 0 && total + len > cap) break;
    const take = kept.length === 0 ? Math.min(len, cap) : len;
    kept.push(take);
    total += take;
  }
  return { order: order.slice(0, total), weaves: kept };
}

/** What a phone or the guest web may ask on the wire. Both read the one Home
 *  feed, `proximity` (MESITA-7432). "family" is gone (MESITA-5181, Pato: "remove older. it
 *  doesn't matter if phone breaks for the moment"): an old build asking it
 *  gets a 400. */
const RANK_MODES = ["nearby", "popular"] as const;
export type RankMode = (typeof RANK_MODES)[number];

export function isRankMode(v: unknown): v is RankMode {
  return typeof v === "string" && (RANK_MODES as readonly string[]).includes(v);
}

