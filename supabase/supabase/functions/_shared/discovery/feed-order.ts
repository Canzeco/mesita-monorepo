// THE FEED'S ORDER (MESITA-7432), for every list: the regular places best
// first, one Premier slot after every `premierEvery` of them, pages of
// `batch`, then Temperature's shuffle inside each page. Home, a picked city,
// the Map and the two money lists all call `orderFeed`.

import type { FeedKey } from "./discovery-feeds.ts";
import { type FeedLane, type FeedParams, premierLane } from "./discovery-feed-params.ts";
import { cutAtWeave, shuffleWeaves, weaveFeed } from "./pipeline-signals-weave.ts";

export type FeedOrder = {
  order: string[];
  /** The places in Premier slots: Premier places only. */
  adIds: string[];
  laneOf: Record<string, FeedLane>;
  /** Each page's length: `batch`, the last one shorter. */
  weaves: number[];
  /** id → its 1-based rank before the shuffle. */
  rankOf: Map<string, number>;
  /** Places ranked before the cap. */
  ranked: number;
  capped: boolean;
};

export function orderFeed(args: {
  feed: FeedKey;
  row: FeedParams;
  /** Every place, best score first. */
  regular: readonly string[];
  /** Every place by score × Premier, best first. */
  slotted: readonly string[];
  /** The Premier places. */
  premier: ReadonlySet<string>;
  seed: number;
  /** Places this guest has been shown: last on the first page. */
  seen?: ReadonlySet<string>;
  cap?: number;
}): FeedOrder {
  const { feed, row } = args;
  // Premier ×1 is off: no slot, whatever Premier every says.
  const every = row.premier > 1 ? row.premierEvery : 0;
  const woven = weaveFeed(args.regular, args.slotted, args.premier, every, row.batch);
  const cap = args.cap ?? Number.POSITIVE_INFINITY;
  const cut = cutAtWeave(woven.order, woven.weaves, cap);
  const keep = new Set(cut.order);
  const adIds = woven.adIds.filter((id) => keep.has(id));
  const slots = new Set(adIds);
  const laneOf: Record<string, FeedLane> = {};
  for (const id of cut.order) laneOf[id] = slots.has(id) ? premierLane(feed) : feed;
  return {
    order: shuffleWeaves({
      order: cut.order,
      weaves: cut.weaves,
      adSlot: slots,
      seen: args.seen ?? new Set(),
      temperature: row.temperature,
      seed: args.seed,
    }),
    adIds,
    laneOf,
    weaves: cut.weaves,
    rankOf: new Map(woven.order.map((id, i) => [id, i + 1] as const)),
    ranked: woven.order.length,
    capped: woven.order.length > cap,
  };
}

/** A seed that holds for a day (UTC), for a list whose client sends none: the
 *  Map, and the money lists, whose pages are asked one by one. */
export function daySeed(key = "", at: Date = new Date()): number {
  const s = `${key}:${at.toISOString().slice(0, 10)}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}
