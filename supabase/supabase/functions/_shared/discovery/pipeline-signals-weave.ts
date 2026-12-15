// Home's order (MESITA-4454, MESITA-4517, MESITA-5170): the weave of a feed's
// lanes, the keyed shuffle, the cut on a weave boundary and the two rank
// modes. Split from pipeline-signals.ts (MESITA-7049).

// ── The weave and the shuffle (MESITA-4454) ─────────────────────────────────

/** One organic lane of a feed (MESITA-4517): its ranked ids and how many
 *  places it gives each weave. `key` names the lane (a recipe row). */
type WeaveLane = { key: string; ids: readonly string[]; batch: number };

/**
 * THE WEAVE (MESITA-4517, MESITA-4548): a feed is its lanes' batches, round
 * after round. Each round takes the next `batch` unseen ids of every organic
 * lane, in lane order (an earlier lane claims a shared place first), and
 * interleaves them one from each lane. Then ad slots go in: one after every
 * `adEvery` organic places, drawn round-robin from the feed's Inorganic
 * lanes, each giving at most its batch per round. A place appears once.
 * Rounds repeat until no organic lane has an unseen id left. `weaves` holds
 * each round's length: the first is Home's first screen and the shuffle's
 * pool. `laneOf` names the lane every id took.
 */
export function weaveLanes(
  organic: readonly WeaveLane[],
  inorganic: WeaveLane | readonly WeaveLane[] | null,
  adEvery: number,
): { order: string[]; adIds: string[]; laneOf: Record<string, string>; weaves: number[] } {
  const every = Number.isFinite(adEvery) ? Math.floor(adEvery) : 0;
  const ads = inorganic === null ? [] : Array.isArray(inorganic) ? inorganic : [inorganic as WeaveLane];
  const seen = new Set<string>();
  const order: string[] = [];
  const adIds: string[] = [];
  const laneOf: Record<string, string> = {};
  const weaves: number[] = [];
  const at = organic.map(() => 0);
  const adAt = ads.map(() => 0);
  let nextAdLane = 0;
  const batchOf = (n: number) => (Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1);
  for (;;) {
    // Each lane's next batch, claimed in lane order.
    const batches = organic.map((lane, li) => {
      const out: string[] = [];
      const want = batchOf(lane.batch);
      while (out.length < want && at[li] < lane.ids.length) {
        const id = lane.ids[at[li]++];
        if (seen.has(id)) continue;
        seen.add(id);
        laneOf[id] = lane.key;
        out.push(id);
      }
      return out;
    });
    const chunk: string[] = [];
    for (let i = 0; batches.some((b) => i < b.length); i++) {
      for (const b of batches) if (i < b.length) chunk.push(b[i]);
    }
    if (chunk.length === 0) break;
    const start = order.length;
    const quota = ads.map((l) => batchOf(l.batch));
    // The next unseen Premier id, round-robin over lanes with quota left.
    const nextAd = (): string | null => {
      for (let tries = 0; tries < ads.length; tries++) {
        const li = (nextAdLane + tries) % ads.length;
        if (quota[li] <= 0) continue;
        while (adAt[li] < ads[li].ids.length) {
          const id = ads[li].ids[adAt[li]++];
          if (seen.has(id)) continue;
          seen.add(id);
          laneOf[id] = ads[li].key;
          quota[li]--;
          nextAdLane = (li + 1) % ads.length;
          return id;
        }
      }
      return null;
    };
    let sinceAd = 0;
    for (const id of chunk) {
      order.push(id);
      sinceAd++;
      if (ads.length > 0 && every > 0 && sinceAd >= every) {
        sinceAd = 0;
        const ad = nextAd();
        if (ad !== null) {
          order.push(ad);
          adIds.push(ad);
        }
      }
    }
    weaves.push(order.length - start);
  }
  return { order, adIds, laneOf, weaves };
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

/** How many leading weaves form the first-screen pool per feed (MESITA-5170):
 *  Nearby stays near (its own first weave), Popular reaches deeper. */
export const POOL_WEAVES = { nearby: 1, popular: 3 } as const;

/** Salt for the Premier rotation, so it is not tied to the organic draw. */
const AD_SALT = 0x9e3779b9;

/**
 * A NEW FEED ON EVERY RELOAD (MESITA-5170, Pato: "after each new RELOAD, a
 * new feed must be generated"). The woven order is cut into its weaves; ad
 * slots (ids in `adSlot`) never move, so the "one ad after every N organic
 * places" spacing holds on every page.
 *
 *  - The POOL (the first `poolWeaves` weaves): its organic ids are split into
 *    places this guest has not been shown, then those in `seen`; each group is
 *    shuffled by the feed's Temperature, keyed by its rank inside the group;
 *    the result fills the pool's organic positions in order. So a reload
 *    brings places new to this guest onto the first screen. The Premier ids
 *    in the pool's ad slots are permuted uniformly (salted seed), so the same
 *    ad does not sit in the same slot on every reload.
 *  - Every weave after the pool: its organic ids are shuffled in place.
 *
 * T ≤ 0: no shuffle and no ad rotation; seen places still go last. Ids and
 * weave lengths are preserved exactly.
 */
export function shuffleWeaves(args: {
  order: readonly string[];
  weaves: readonly number[];
  adSlot: ReadonlySet<string>;
  seen: ReadonlySet<string>;
  poolWeaves: number;
  temperature: number;
  seed: number;
}): string[] {
  const { order, adSlot, seen, temperature, seed } = args;
  const out = [...order];
  const hot = Number.isFinite(temperature) && temperature > 0;
  // Weave boundaries; a remainder past the listed weaves is its own weave.
  const bounds: Array<[number, number]> = [];
  let at = 0;
  for (const len of args.weaves) {
    const end = Math.min(order.length, at + Math.max(0, Math.floor(len)));
    if (end > at) bounds.push([at, end]);
    at = end;
  }
  if (at < order.length) bounds.push([at, order.length]);
  const fill = (positions: number[], ids: string[]) => positions.forEach((p, i) => (out[p] = ids[i]));
  const shuffled = (ids: string[]) => (hot ? cutAndShuffle(ids, ids.length, temperature, seed) : ids);
  const poolCount = Math.max(1, Math.floor(args.poolWeaves));
  const poolEnd = bounds[Math.min(poolCount, bounds.length) - 1]?.[1] ?? 0;
  // The pool.
  const organicPos: number[] = [];
  const adPos: number[] = [];
  for (let p = 0; p < poolEnd; p++) (adSlot.has(order[p]) ? adPos : organicPos).push(p);
  const organic = organicPos.map((p) => order[p]);
  fill(organicPos, [
    ...shuffled(organic.filter((id) => !seen.has(id))),
    ...shuffled(organic.filter((id) => seen.has(id))),
  ]);
  if (hot && adPos.length > 1) {
    const salt = (seed ^ AD_SALT) >>> 0;
    const ads = adPos
      .map((p) => order[p])
      .sort((a, b) => keyedUniform(salt, a) - keyedUniform(salt, b) || (a < b ? -1 : a > b ? 1 : 0));
    fill(adPos, ads);
  }
  // Every weave after the pool.
  for (const [start, end] of bounds) {
    if (start < poolEnd) continue;
    const pos: number[] = [];
    for (let p = start; p < end; p++) if (!adSlot.has(order[p])) pos.push(p);
    fill(pos, shuffled(pos.map((p) => order[p])));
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

/** The two questions Home asks (Nearby · Popular, MESITA-5176); a family
 *  narrows either. "family" is gone (MESITA-5181, Pato: "remove older. it
 *  doesn't matter if phone breaks for the moment"): an old build asking it
 *  gets a 400. */
const RANK_MODES = ["nearby", "popular"] as const;
export type RankMode = (typeof RANK_MODES)[number];

export function isRankMode(v: unknown): v is RankMode {
  return typeof v === "string" && (RANK_MODES as readonly string[]).includes(v);
}

/** A Home chip's key → its mode (DX-c): `near` → nearby, anything else
 *  (`all`, a family key) → popular, what a family alone asks since
 *  MESITA-5181. Stored chip keys are never renamed. */
export function rankModeForChip(key: string): RankMode {
  if (key === "near") return "nearby";
  return "popular";
}
