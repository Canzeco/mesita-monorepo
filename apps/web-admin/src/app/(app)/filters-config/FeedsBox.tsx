"use client";

import { Shuffle } from "lucide-react";
import {
  Collapsible,
  NumberCell,
  NumberField,
  Notice,
  SectionCard,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/admin-ui";
import { cn } from "@/components/admin-ui/cn";
import type { ConfigSeed } from "@/components/admin-ui/use-config-editor";
import {
  MAP_DOTS_SHOWN_MAX,
  MAP_DOTS_SHOWN_MIN,
  MAP_PLACES_SHOWN_MAX,
  MAP_PLACES_SHOWN_MIN,
  MIX_BOUNDS,
  type DiscoveryConfig,
  type RankMode,
  type RecipeRow,
} from "./catalog";
import { FEEDS, type FeedKey, LIVE_FEED_KEYS, perWeave, splitBatch } from "./discovery-feeds";
import {
  BOX_SLICES,
  Fixed,
  Group,
  laneName,
  Meta,
  same,
  Save,
  unsaved,
  useDiscoveryEditor,
} from "./PipelineBoxes";

// 3 ─ Feeds ────────────────────────────────────────────────────────────────
//
// What a guest sees (MESITA-5151, MESITA-5162). One card (MESITA-5172,
// Pato: "make a better design for this stupid feed"): one line of shared
// numbers (each lane's places per round, the places between ads), then a row
// per feed with a strip of its first screen, lane by lane, ads in red. The
// rows come from the one feed definition the Edge Functions weave from
// (discovery-feeds.ts, pinned by discovery-surface.contract.test.ts). Pay and
// Prepay are not feeds: nothing weaves them.

const NO_ADS = "no ads: the gap between ads is bigger than a round's places";

/** The `map` keys Feeds' Map section edits (MESITA-5276). */
const MAP_SIZE = ["placesShown", "dotsShown"] as const;

/** The Map feed's pins and marks in words, under Feeds' Map section
 *  (MESITA-5276). */
function mapSizeHint(cfg: DiscoveryConfig): string {
  const pins = cfg.map.placesShown;
  const marks = cfg.map.dotsShown;
  const w = feedWeave(cfg, "map");
  const per = w === null ? null : pins / w.total;
  const weaves = per === null ? "" : ` = ${Number.isInteger(per) ? per : per.toFixed(1)} ${per === 1 ? "weave" : "weaves"}`;
  const dots = marks <= pins ? "no dots" : `then ${marks - pins} dots`;
  return `The Map feed: ${pins} pins${weaves}, ${dots}.`;
}

/** Feeds is unsaved only when `params.mix` differs (MESITA-5151); the
 *  batches moved to Lanes (MESITA-5262). */
const feedsDirty = (a: DiscoveryConfig, b: DiscoveryConfig) =>
  !same(a.params.mix, b.params.mix) || MAP_SIZE.some((k) => a.map[k] !== b.map[k]);

/** One feed's full weave from a config: organic, inorganic and total. Each
 *  organic lane gives its batch split by the feed's organic lane count. */
function feedWeave(cfg: DiscoveryConfig, key: FeedKey) {
  const f = FEEDS[key];
  const batch = (row: string) => cfg.params.recipes[row as RecipeRow]?.batch ?? Number.NaN;
  const organic = f.organic.reduce((n, row) => n + splitBatch(batch(row), f.organic.length), 0);
  if (f.organic.some((row) => !Number.isFinite(batch(row)))) return null;
  return perWeave(organic, batch(f.inorganic), cfg.params.mix.adEvery);
}

type Slot = "places" | "nearby" | "popular" | "map" | "ad";

/** The first screen's slots in order (MESITA-5172): the organic lanes'
 *  places interleaved one from each (one lane per feed), one
 *  ad after every `adEvery` organic places, at most Premier's round — the
 *  shape `weaveLanes` gives the first weave. Which places fill them is the
 *  reload's shuffle; the shape is fixed. */
function firstScreenSlots(cfg: DiscoveryConfig, key: FeedKey): Slot[] {
  const f = FEEDS[key];
  const batch = (row: string) => cfg.params.recipes[row as RecipeRow]?.batch ?? 0;
  const counts = f.organic.map((row) => splitBatch(batch(row), f.organic.length));
  const organic: Slot[] = [];
  for (let i = 0; counts.some((n) => i < n); i++) {
    f.organic.forEach((row, li) => {
      if (i < counts[li]) organic.push(row as Slot);
    });
  }
  const every = Math.floor(cfg.params.mix.adEvery);
  let ads = Math.max(0, Math.floor(batch(f.inorganic)));
  const out: Slot[] = [];
  let since = 0;
  for (const slot of organic) {
    out.push(slot);
    since++;
    if (every > 0 && since >= every && ads > 0) {
      out.push("ad");
      ads--;
      since = 0;
    }
  }
  return out;
}

const SLOT_CLASS: Record<Slot, string> = {
  places: "bg-foreground",
  nearby: "bg-foreground",
  popular: "bg-muted-foreground/40",
  map: "bg-muted-foreground",
  ad: "bg-destructive",
};

/** The first screen as squares, lane by lane, ads in red. */
function FirstScreen({ slots }: { slots: Slot[] }) {
  const n = (s: Slot) => slots.filter((x) => x === s).length;
  const parts = [
    n("places") ? `${n("places")} Places` : null,
    n("nearby") ? `${n("nearby")} Nearby` : null,
    n("popular") ? `${n("popular")} Popular` : null,
    n("map") ? `${n("map")} Map` : null,
    `${n("ad")} ads`,
  ].filter(Boolean);
  return (
    <span role="img" aria-label={`First screen: ${parts.join(", ")}`} className="flex flex-wrap gap-0.5">
      {slots.map((slot, i) => (
        <span key={i} className={cn("size-2.5 rounded-[2px]", SLOT_CLASS[slot])} />
      ))}
    </span>
  );
}


/** The feeds whose first screen would hold no ad while ads are on: Premier's
 *  ad slots silently gone (the gap is shared). */
function feedsWithoutAds(cfg: DiscoveryConfig): string[] {
  if (cfg.params.mix.adEvery <= 0) return [];
  return LIVE_FEED_KEYS.filter((k) => feedWeave(cfg, k)?.inorganic === 0).map((k) => FEEDS[k].name);
}

/** The Temperature a Home feed's row edits: its own mode's, and Nearby's for
 *  Home Places (the one every Home rank reads while Home is one list). */
const temperatureKey = (k: FeedKey): RankMode | null => (k === "map" ? null : k === "popular" ? "popular" : "nearby");

/** A feed's lanes in plain words: "Nearby Organic + Nearby Inorganic". */
const lanesOf = (key: FeedKey) => [...FEEDS[key].organic, FEEDS[key].inorganic].map(laneName).join(" + ");

export function FeedsBox(seed: ConfigSeed<DiscoveryConfig>) {
  const editor = useDiscoveryEditor(seed, BOX_SLICES.feeds);
  const { cfg, setCfg, saved, setOk, pending, loadBlocked } = editor;
  const off = pending || loadBlocked;
  const mix = cfg.params.mix;
  const patchMix = (p: Partial<DiscoveryConfig["params"]["mix"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, params: { ...c.params, mix: { ...c.params.mix, ...p } } }));
  };
  const patchMap = (p: Partial<DiscoveryConfig["map"]>) => {
    setOk(false);
    setCfg((c) => ({ ...c, map: { ...c.map, ...p } }));
  };
  const dirty = feedsDirty(cfg, saved);
  const noAds = feedsWithoutAds(cfg);
  const T = MIX_BOUNDS.temperature;
  const A = MIX_BOUNDS.adEvery;
  const P = MIX_BOUNDS.premierMultiplier;
  return (
    <SectionCard
      id="s-feeds"
      icon={<Shuffle />}
      title="Feeds"
      subtitle="What a guest sees on Home and the Map, built from its two lanes."
      right={unsaved(dirty)}
      className="scroll-mt-20"
    >
      <div className="mt-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 type-body">
          <span className="text-muted-foreground">Batch sizes are in Lanes</span>
          <span aria-hidden className="bg-border hidden h-5 w-px sm:block" />
          <label className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <NumberCell
              ariaLabel={`Places between ads (${A.min}–${A.max}, 0 = no ads)`}
              value={mix.adEvery}
              min={A.min}
              max={A.max}
              disabled={off}
              onChange={(adEvery) => patchMix({ adEvery })}
            />
            <span>{mix.adEvery === 0 ? "no ads" : mix.adEvery === 1 ? "place between ads" : "places between ads"}</span>
            <span className="text-muted-foreground type-meta tabular-nums">
              {A.min}–{A.max}, 0 = no ads
            </span>
          </label>
          <span aria-hidden className="bg-border hidden h-5 w-px sm:block" />
          {/* MESITA-6694: Premier's rank multiplier, Pato's one number. A
              Premier place scores × this ^ the lane's Premier exponent in the
              Inorganic lanes; Organic lanes ignore it. */}
          <label className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>Premier multiplier</span>
            <NumberCell
              ariaLabel={`Premier multiplier (${P.min}–${P.max}, 1 = no boost)`}
              value={mix.premierMultiplier}
              min={P.min}
              max={P.max}
              decimals
              disabled={off}
              onChange={(premierMultiplier) => patchMix({ premierMultiplier })}
            />
            <span className="text-muted-foreground type-meta tabular-nums">
              ×, {P.min}–{P.max}, 1 = no boost, raised to each lane&apos;s Premier exponent
            </span>
          </label>
        </div>
        <Table>
          <THead>
            <Tr>
              <Th sticky>Feed</Th>
              <Th className="align-bottom">First screen</Th>
              <Th numeric className="align-bottom">Per screen</Th>
              <Th numeric className="align-bottom whitespace-normal">
                <span className="block">Temperature</span>
                <span className="text-muted-foreground type-meta block font-normal tabular-nums">
                  {T.min}–{T.max}
                </span>
              </Th>
            </Tr>
          </THead>
          <TBody>
            {LIVE_FEED_KEYS.map((key) => {
              const f = FEEDS[key];
              const w = feedWeave(cfg, key);
              const tKey = temperatureKey(key);
              return (
                <Tr key={key}>
                  <Td sticky className="min-w-36 font-medium">
                    {f.name}
                    <span className="text-muted-foreground type-meta block font-normal">
                      {lanesOf(key)}
                      {f.distance ? "" : " · no distance"}
                    </span>
                  </Td>
                  <Td className="min-w-40 sm:min-w-56">
                    <FirstScreen slots={firstScreenSlots(cfg, key)} />
                  </Td>
                  <Td numeric className="type-meta text-muted-foreground whitespace-nowrap">
                    {w === null ? <Fixed>—</Fixed> : `${w.total} · ${w.inorganic} ads`}
                  </Td>
                  <Td numeric>
                    {tKey ? (
                      <NumberCell
                        ariaLabel={`${f.name}, Temperature`}
                        value={mix.temperature[tKey]}
                        min={T.min}
                        max={T.max}
                        decimals
                        disabled={off}
                        onChange={(v) => patchMix({ temperature: { ...mix.temperature, [tKey]: v } })}
                        className="ml-auto"
                      />
                    ) : (
                      <Fixed>—</Fixed>
                    )}
                  </Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
        <div className="text-muted-foreground type-meta flex flex-wrap items-center gap-x-4 gap-y-1">
          {([...LIVE_FEED_KEYS.flatMap((k) => FEEDS[k].organic as readonly Slot[]), "ad"] as const).map((slot) => (
            <span key={slot} className="flex items-center gap-1.5">
              <span className={cn("size-2.5 rounded-[2px]", SLOT_CLASS[slot])} />
              {slot === "ad" ? "Ad (Inorganic)" : laneName(slot)}
            </span>
          ))}
        </div>
        {/* THE MAP (Pato, 2026-11-30, MESITA-5276: "max pins shown and that
            shit are defined in the feed box, which will have a special section
            for map"): what the Map feed may show, after its two lanes weave. */}
        <Group title="Map">
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField
              label="Most pins shown"
              value={cfg.map.placesShown}
              min={MAP_PLACES_SHOWN_MIN}
              max={MAP_PLACES_SHOWN_MAX}
              disabled={off}
              hint="Full pins, each with a card in the carousel."
              onChange={(placesShown) => patchMap({ placesShown })}
            />
            <NumberField
              label="Most marks shown (pins + dots)"
              value={cfg.map.dotsShown}
              min={MAP_DOTS_SHOWN_MIN}
              max={MAP_DOTS_SHOWN_MAX}
              disabled={off}
              hint="Past the pins, the same Map feed continues as small dots with no card."
              onChange={(dotsShown) => patchMap({ dotsShown })}
            />
          </div>
          <Meta>{mapSizeHint(cfg)}</Meta>
        </Group>
      </div>
      {noAds.length > 0 ? (
        <Notice tone="warning" className="mt-4">
          {noAds.join(", ")}: {NO_ADS}.
        </Notice>
      ) : null}
      <Save editor={editor} dirty={dirty} />
      <Collapsible summary="How it works">
        <div className="flex flex-col gap-3">
          <Meta>
            A feed is what a guest sees, built from the Lanes box. Each round takes each lane&apos;s Batch size
            (set in Lanes). An ad follows every N places (N = places between ads), up to the Premier
            lane&apos;s places for the round. Rounds
            repeat until the lanes run out, and a place appears once. Guests see &ldquo;Ad&rdquo; only on a
            Premier place in an ad slot. At 0 there are no ads.
          </Meta>
          <Meta>
            Home: every round is reshuffled by the feed&apos;s Temperature on every reload, ads fixed in
            place. 0 = the same order · 0.1 keeps ranking order among places the guest hasn&apos;t seen · 0.5
            mixes the top · 3+ ≈ random. Places this guest has already been shown move down either way; the
            first screen draws from the feed&apos;s first rounds. A reload (a new page load on the web; a pull, a cold start or 30 minutes away on the phone)
            and a move of more than 300 m make a new feed; the server keeps none. The Map: the same rounds,
            never shuffled; Most pins shown and Most marks shown in the Map section above cut it into pins and dots.
          </Meta>
        </div>
      </Collapsible>
    </SectionCard>
  );
}
