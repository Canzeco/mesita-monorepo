"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight, MapPin, QrCode, SlidersHorizontal, TriangleAlert, X } from "lucide-react";
import { LocationPicker } from "@/components/consumer/home/LocationPicker";
import { KeptScroll } from "@/components/consumer/nav/KeptScroll";
import { LocalDialog } from "@/components/consumer/overlay/LocalOverlay";
import { BAR } from "@/components/consumer/search/header-classes";
import { SearchBar } from "@/components/consumer/search/SearchBar";
import { EmptyState } from "@/components/shared/EmptyState";
import { Skeleton } from "@/components/shared/Skeleton";
import { Button } from "@/components/ui/button";
import { newSessionToken } from "@/components/consumer/search/search-utils";
import { prepayOnSale, voucherPct } from "@mesita/place-profile/lib/offers";
import { EFError } from "@/lib/api/_invoke";
import { apiSuggestPlacesWithIdle, type PlacePrediction } from "@/lib/api/places";
import type { PayPlace } from "@/lib/api/wallet";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { cn, formatKm } from "@/lib/utils";
import { placeOffersPath } from "@/lib/consumer-route-contract";
import { PlacePhoto } from "./pay-common";
import type { Loc } from "./pay-location";

// PREPAY CREDITS, OFFER FIRST (Pato, 2026-11-29, MESITA-5194: "A Prepay +
// B Pay"): every place sells the same package (MESITA-5134), so Small ·
// Medium · Big show ONCE, as tiles over the list (no Welcome tile), not as
// four columns on every
// row. A picked tile rides to the place's Offers as `?pick=`. Then the search
// and the places, nearest first: photo, name, distance, ›. A place that
// sells nothing reads "No offers". A row opens its Offers. Pay Bill has no
// list since MESITA-5194: its tile opens the QR (the waiter's code names the
// place). This was the Wallet's two lists (MESITA-4838), a sheet
// (MESITA-4232), /wallet/buy (MESITA-4597), Nearby Offers (MESITA-4765) and
// /pay/pick (MESITA-4837).

/** Prepay is binary: every place, or the ones selling. */
type ShowId = "all" | "one";

/** The vouchers a place may sell, Welcome first (MESITA-5178). */
const VOUCHERS_SHOWN = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"] as const;

/** THREE TILES, NO WELCOME (Pato, 2026-11-29, MESITA-5194: "for prepay just
 *  keep the three offers, don't include welcome"): Small · Medium · Big, by
 *  name, not amount; the price is the server's catalog line on Offers. */
const TILES = ["voucher_200", "voucher_1000", "voucher_5000"] as const;
type VoucherKey = (typeof TILES)[number];
const TILE_NAMES = ["Small", "Medium", "Big"] as const;

const PREPAY_SHOWS: { id: ShowId; label: string }[] = [
  { id: "all", label: "All places" },
  { id: "one", label: "Sells a prepayment" },
];

/** Prepay is on sale here (the server's flag, MESITA-5134) and it sells at
 *  least one of the four. */
function sellsOneVoucher(p: PayPlace): boolean {
  if (!p.offers || !prepayOnSale({ sell: p.offers.sell, vouchers_on_sale: p.vouchers_on_sale })) return false;
  return VOUCHERS_SHOWN.some((k) => p.offers?.sell.includes(k) === true);
}

function byDistance(a: PayPlace, b: PayPlace): number {
  return (a.distance_m ?? Number.POSITIVE_INFINITY) - (b.distance_m ?? Number.POSITIVE_INFINITY);
}

function byName(a: PayPlace, b: PayPlace): number {
  return (a.name ?? "").localeCompare(b.name ?? "", undefined, { sensitivity: "base" });
}

/** Nearest first; without a location, by name. */
function orderPlaces(list: PayPlace[], located: boolean): PayPlace[] {
  return list
    .map((p, i) => ({ p, i }))
    .sort((a, b) => (located ? byDistance(a.p, b.p) : 0) || byName(a.p, b.p) || a.i - b.i)
    .map(({ p }) => p);
}

/** "350 m", "1.4 km". */
function distanceWords(m: number | null): string | null {
  if (m === null) return null;
  return m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : formatKm(m / 1000);
}

/** The package's bonus per voucher: the live numbers of a place that sells
 *  (every place sells the same, MESITA-5134), else the package default. */
function packageBonuses(places: PayPlace[] | null): number[] {
  const source = places?.find(sellsOneVoucher)?.offers ?? null;
  return TILES.map((k) => voucherPct(source, k));
}

/** The place's Offers, the picked voucher chosen there when the guest can buy it. */
export function prepayPath(placeId: string, pick: string | null): string {
  const base = placeOffersPath(placeId, "prepayment");
  return pick ? `${base}${base.includes("?") ? "&" : "?"}pick=${encodeURIComponent(pick)}` : base;
}

function FilterChoice({ on, label, onPick }: { on: boolean; label: string; onPick: () => void }) {
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={on}
      className={cn("flex h-12 w-full items-center justify-between rounded-xl px-3 text-left text-base font-semibold", on && "bg-muted")}
    >
      {label}
      <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", on ? "bg-foreground" : "border-border border")} aria-hidden />
    </button>
  );
}

/** Location, then what to show. */
function ListFilters({
  open,
  show,
  onShow,
  onClose,
}: {
  open: boolean;
  show: ShowId;
  onShow: (id: ShowId) => void;
  onClose: () => void;
}) {
  return (
    <LocalDialog open={open} onClose={onClose} ariaLabel="Filters" fit>
      <div className="border-border flex h-14 shrink-0 items-center border-b pr-1.5 pl-5">
        <h2 className="flex-1 text-base font-semibold">Filters</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="hover:bg-muted flex h-11 w-11 items-center justify-center rounded-xl">
          <X className="h-6 w-6" strokeWidth={2.25} aria-hidden />
        </button>
      </div>
      <div className="flex min-h-0 flex-col gap-5 overflow-y-auto px-5 py-4">
        <section className="flex flex-col gap-2">
          <h3 className="text-muted-foreground text-sm font-semibold">Location</h3>
          <LocationPicker wide />
        </section>
        <section className="flex flex-col gap-1">
          <h3 className="text-muted-foreground px-1 text-sm font-semibold">Show</h3>
          {PREPAY_SHOWS.map((o) => (
            <FilterChoice key={o.id} on={show === o.id} label={o.label} onPick={() => onShow(o.id)} />
          ))}
        </section>
      </div>
    </LocalDialog>
  );
}

export function PlaceList({
  places: all,
  failed,
  loc,
  onUseLocation,
  onNotNow,
  onRefresh,
  onPick,
}: {
  /** Nearest first; null while they load. */
  places: PayPlace[] | null;
  failed: boolean;
  loc: Loc;
  onUseLocation: () => void;
  onNotNow: () => void;
  onRefresh: () => void;
  /** The place, and the voucher picked above the list (null: none). */
  onPick: (placeId: string, pick: string | null) => void;
}) {
  const supabase = useBrowserSupabase();
  const [query, setQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [show, setShow] = useState<ShowId>("all");
  const [pick, setPick] = useState<VoucherKey | null>(null);
  const choose = (placeId: string) => onPick(placeId, pick);
  const [hits, setHits] = useState<PlacePrediction[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const tokenRef = useRef(newSessionToken());
  const idleRef = useRef(1000);
  const trimmed = query.trim();
  const querying = trimmed.length >= 2;
  const lat = loc.state === "on" ? loc.at.lat : null;
  const lng = loc.state === "on" ? loc.at.lng : null;
  const places = all;
  const matches = (places ?? []).filter((p) => show === "all" || sellsOneVoucher(p));
  const shown = orderPlaces(matches, loc.state === "on");
  const filtersOn = show !== "all";

  function changeQuery(next: string) {
    setQuery(next);
    if (next.trim().length >= 2) setSearching(true);
    else {
      setSearching(false);
      setHits([]);
      setSearchError(null);
      tokenRef.current = newSessionToken();
    }
  }

  useEffect(() => {
    if (!querying) return;
    let cancelled = false;
    const handle = window.setTimeout(async () => {
      try {
        const { predictions, idleSec } = await apiSuggestPlacesWithIdle(
          supabase,
          trimmed,
          tokenRef.current,
          lat !== null && lng !== null ? { lat, lng } : null,
          "fast",
        );
        if (idleSec !== null) idleRef.current = Math.round(idleSec * 1000);
        if (cancelled) return;
        setHits(predictions.filter((p) => p.kind !== "location"));
        setSearchError(null);
      } catch (err) {
        if (cancelled) return;
        setHits([]);
        setSearchError(err instanceof EFError && err.status === 502 ? "Search is unavailable right now." : "Search failed. Try again.");
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, idleRef.current);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [querying, trimmed, supabase, lat, lng]);
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-pay-list="prepay">
      {/* THE TILES, THEN SEARCH AND FILTERS, THEN THE LIST (MESITA-5194;
          search, filters, list since Pato, 2026-11-25, MESITA-4973).
          An empty bar is the nearby table. Typing searches every place
          (MESITA-4975). Filters hold the location and what the table
          shows (no sort since MESITA-5134: nearest first, by name without a
          location). The controls share the title's 16px inset
          (MESITA-4978). The column bar stays full width. */}
      <div className="border-border bg-card flex shrink-0 flex-col gap-2 border-b px-4 pt-3 pb-3">
        <OfferTiles bonuses={packageBonuses(places)} pick={pick} onPick={setPick} />
        <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,1fr)] gap-2">
          <div className={cn(BAR, "h-12 w-full")} data-pay-pick-search>
            <SearchBar
              query={query}
              showClear={query.length > 0}
              onQueryChange={changeQuery}
              onClear={() => changeQuery("")}
              placeholder="Search a place"
              label="Search a place"
            />
          </div>
          <button
            type="button"
            onClick={() => setFiltersOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={filtersOpen}
            className={cn(
              "flex h-12 min-w-0 items-center justify-center gap-1.5 rounded-2xl px-2 text-sm font-semibold transition",
              filtersOn ? "bg-foreground text-background" : "bg-muted text-foreground hover:bg-border",
            )}
            data-pay-filters
          >
            <SlidersHorizontal className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
            Filters
          </button>
        </div>
        <ListFilters
          open={filtersOpen}
          show={show}
          onShow={setShow}
          onClose={() => setFiltersOpen(false)}
        />
      </div>
      {/* FOR THE MOMENT (Pato, 2026-11-26, MESITA-5005): a yellow warning over the places. */}
      <p className="flex shrink-0 items-start gap-2 border-b border-amber-400 bg-amber-200 px-4 py-3 text-sm font-semibold text-amber-950" data-pay-test-banner>
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden />
        <span>Test mode. No real money is moving, and the offers are fake.</span>
      </p>
      <section className="mb-[max(0.5rem,env(safe-area-inset-bottom))] flex min-h-0 flex-1 flex-col" aria-label="Places" data-pay-list-box>
      <div className="bg-card text-foreground flex min-h-0 flex-1 flex-col overflow-hidden">
      <KeptScroll className="scrollbar-hide min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {loc.state === "prime" ? (
        <div className="border-border border-b px-3.5 py-3">
          <p className="flex items-center gap-2 text-base font-semibold">
            <MapPin className="h-4 w-4 shrink-0" aria-hidden />
            See places near you
          </p>
          <div className="mt-3 flex gap-2">
            <Button className="min-h-11 flex-1 font-semibold" onClick={onUseLocation}>
              Use my location
            </Button>
            <button
              type="button"
              className="border-border bg-card hover:bg-muted min-h-11 flex-1 rounded-xl border px-4 text-sm font-semibold transition"
              onClick={onNotNow}
            >
              Not now
            </button>
          </div>
        </div>
      ) : loc.state === "blocked" ? (
        <p className="text-muted-foreground border-border border-b px-3.5 py-3 text-sm">
          Location is off for mesita.ai. Turn it on in your browser&apos;s site settings.
        </p>
      ) : null}
      {querying ? (
        <SearchHits hits={hits} searching={searching} error={searchError} query={trimmed} onPick={choose} />
      ) : places === null && failed ? (
        <div className="px-3.5 py-4">
          <EmptyState
            inline
            icon={QrCode}
            title="Couldn't load the places"
            description="Check your connection and try again."
            action={{ label: "Try again", onClick: onRefresh }}
          />
        </div>
      ) : places === null || (loc.state === "asking" && places.length === 0) ? (
        <RowsSkeleton />
      ) : places.length === 0 ? (
        <p className="text-muted-foreground px-3.5 py-4 text-sm">
          {loc.state !== "on" ? "Turn on location to see places near you" : "No Mesita place near you"}
        </p>
      ) : shown.length === 0 ? (
        <p className="text-muted-foreground px-3.5 py-4 text-sm">
          No place matches this filter
        </p>
      ) : (
        // ONE PLAIN LIST (MESITA-5194): a row per place, the one button; the
        // offer is the tiles above, not columns (MESITA-4844's table before).
        <div className="divide-border border-border divide-y border-b" data-pay-places>
          {shown.map((p) => (
            <PrepayRow key={p.place_id} p={p} onPick={choose} />
          ))}
        </div>
      )}
      </KeptScroll>
      </div>
      </section>
    </div>
  );
}

/** The typed bar (MESITA-4975): every place, not the nearby table. A Mesita
 *  row opens. A Google-only row stays, with a mark and no way to add it. */
function SearchHits({
  hits,
  searching,
  error,
  query,
  onPick,
}: {
  hits: PlacePrediction[];
  searching: boolean;
  error: string | null;
  query: string;
  onPick: (placeId: string) => void;
}) {
  if (searching && hits.length === 0) return <RowsSkeleton />;
  if (error && hits.length === 0) return <p className="text-muted-foreground px-3.5 py-4 text-sm">{error}</p>;
  if (hits.length === 0) {
    return <p className="text-muted-foreground px-3.5 py-4 text-sm">No place matches &ldquo;{query}&rdquo;</p>;
  }
  return (
    <div className="divide-border border-border divide-y border-b" data-pay-search-hits>
      {hits.map((hit) => (
        <SearchHit key={hit.placeId || hit.mesitaId} hit={hit} onPick={onPick} />
      ))}
    </div>
  );
}

function hitPhoto(hit: PlacePrediction): string | null {
  const card = hit.card;
  const candidates = [card?.profile_photo, ...(Array.isArray(card?.photos) ? card.photos : [])];
  for (const src of candidates) {
    if (typeof src === "string" && src.startsWith("https://")) return src;
  }
  return null;
}

function SearchHit({ hit, onPick }: { hit: PlacePrediction; onPick: (placeId: string) => void }) {
  const onMesita = Boolean(hit.mesitaId);
  const row = (
    <>
      <PlacePhoto place={{ photo: hitPhoto(hit), name: hit.mainText }} className="h-12 w-12" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-semibold">{hit.mainText}</span>
        {hit.secondaryText ? <span className="text-muted-foreground block truncate text-sm">{hit.secondaryText}</span> : null}
      </span>
      {onMesita ? null : (
        <span className="type-label bg-muted text-muted-foreground shrink-0 rounded-xl px-2 py-1.5 text-center leading-tight font-semibold" data-pay-not-on-mesita>
          Not on
          <br />
          Mesita
        </span>
      )}
    </>
  );
  if (onMesita && hit.mesitaId) {
    return (
      <button type="button" onClick={() => onPick(hit.mesitaId!)} className="hover:bg-muted/60 flex w-full items-center gap-3 px-2.5 py-2.5 text-left" data-pay-search-hit>
        {row}
      </button>
    );
  }
  return (
    <div className="flex w-full items-center gap-3 px-2.5 py-2.5" data-pay-search-hit>
      {row}
    </div>
  );
}

/** THE OFFER, ONCE (MESITA-5194): Small · Medium · Big in one row, each its
 *  name and its bonus. Tap picks it (green, ringed); tap again lets go. */
function OfferTiles({ bonuses, pick, onPick }: { bonuses: number[]; pick: VoucherKey | null; onPick: (k: VoucherKey | null) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label="Pick an amount" data-pay-offer-tiles>
      {TILES.map((k, i) => {
        const on = pick === k;
        const pct = bonuses[i] ?? 0;
        return (
          <button
            key={k}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(on ? null : k)}
            className={cn(
              "flex min-h-16 min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl border-2 px-1.5 py-2 text-center transition",
              on ? "border-foreground bg-[#00D66F] text-neutral-950" : "border-transparent bg-[#00D66F]/15 text-foreground",
            )}
            data-pay-offer-tile={k}
          >
            <span className="text-sm font-semibold">{TILE_NAMES[i]}</span>
            <span className="text-base font-semibold whitespace-nowrap tabular-nums max-[374px]:text-sm">{pct > 0 ? `+${pct}% Bonus` : "No bonus"}</span>
          </button>
        );
      })}
    </div>
  );
}

/** A place, one row, the one button: photo, name, distance, ›. A place that
 *  sells nothing says so instead of a distance. */
function PrepayRow({ p, onPick }: { p: PayPlace; onPick: (placeId: string) => void }) {
  const name = p.name ?? "A Mesita place";
  const sells = sellsOneVoucher(p);
  const meta = sells ? distanceWords(p.distance_m) : "No offers";
  return (
    <button
      type="button"
      onClick={() => onPick(p.place_id)}
      aria-label={meta ? `${name}, ${meta}` : name}
      className={cn("hover:bg-muted/60 flex min-h-16 w-full items-center gap-3 px-4 py-2 text-left transition-colors", !sells && "opacity-60")}
      data-pay-pick-place
    >
      <PlacePhoto place={p} className="h-11 w-11" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-semibold">{name}</span>
        {meta ? <span className="text-muted-foreground block truncate text-sm">{meta}</span> : null}
      </span>
      <ChevronRight className="text-muted-foreground h-5 w-5 shrink-0" strokeWidth={2.25} aria-hidden />
    </button>
  );
}

function RowsSkeleton() {
  return (
    <div className="border-border divide-border divide-y border-b" aria-busy>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex h-16 items-center gap-3 px-4">
          <Skeleton className="h-11 w-11 shrink-0 rounded-full" />
          <Skeleton className="h-4 w-40" />
        </div>
      ))}
    </div>
  );
}
