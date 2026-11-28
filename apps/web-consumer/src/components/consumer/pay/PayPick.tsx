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
import { prepayOnSale, voucherPct, welcomeHidesSmall } from "@mesita/place-profile/lib/offers";
import { EFError } from "@/lib/api/_invoke";
import { apiSuggestPlacesWithIdle, type PlacePrediction } from "@/lib/api/places";
import { payPlaceCashbackBps, type PayPlace } from "@/lib/api/wallet";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import { PlacePhoto } from "./pay-common";
import type { Loc } from "./pay-location";

// THE WALLET'S TWO PLACE LISTS (MESITA-4838, Pato: "if i select prepay, then
// the box below displays all the prepay options ... if i select pay, then i
// see places to select below"): a search box and the places, in the menu's
// box. Prepay lists every Mesita place, nearest first. All places includes
// the ones that sell nothing. A column they do not sell is a gray dash
// (MESITA-4989): the same mark in any language, not a 0% bonus. A row
// opens its Offers. Pay lists every place, the ones the guest
// holds credit at first, with what their next bill gets; a
// row opens the one QR with that place over it. The reads and the location
// are PayPage's, shared by both. They were a sheet (MESITA-4232), /wallet/buy
// (MESITA-4597), Nearby Offers (MESITA-4765) and /pay/pick (MESITA-4837).

type ListKind = "prepay" | "pay";

/** ONE PACKAGE FOR EVERY PLACE (MESITA-5134): every place with offers on
 *  gives the same bonuses, so "Best offers" sorted nothing and went. Places
 *  sort by distance, by name without a location. */

/** Prepay is binary. Pay is all places, or the ones with cashback. */
type ShowId = "all" | "one" | "cashback";

const VOUCHERS_SHOWN = ["voucher_200", "voucher_1000", "voucher_5000"] as const;

const PREPAY_SHOWS: { id: ShowId; label: string }[] = [
  { id: "all", label: "All places" },
  { id: "one", label: "Sells a prepayment" },
];

const PAY_SHOWS: { id: ShowId; label: string }[] = [
  { id: "all", label: "All" },
  { id: "cashback", label: "Cashback" },
];

/** Prepay is on sale here (the server's flag, MESITA-5134) and it sells at
 *  least one size, or Welcome in Small's place. */
function sellsOneVoucher(p: PayPlace): boolean {
  if (!p.offers || !prepayOnSale({ sell: p.offers.sell, vouchers_on_sale: p.vouchers_on_sale })) return false;
  return VOUCHERS_SHOWN.some((k) => p.offers?.sell.includes(k) === true) || welcomeHidesSmall(p.offers.sell);
}

function byDistance(a: PayPlace, b: PayPlace): number {
  return (a.distance_m ?? Number.POSITIVE_INFINITY) - (b.distance_m ?? Number.POSITIVE_INFINITY);
}

function byName(a: PayPlace, b: PayPlace): number {
  return (a.name ?? "").localeCompare(b.name ?? "", undefined, { sensitivity: "base" });
}

function passesShow(p: PayPlace, kind: ListKind, show: ShowId): boolean {
  if (show === "all") return true;
  if (kind === "prepay") return show === "one" && sellsOneVoucher(p);
  if (show === "cashback") return payPlaceCashbackBps(p) > 0;
  return false;
}

/** Nearest first; without a location, by name. */
export function orderPlaces(list: PayPlace[], located: boolean): PayPlace[] {
  return list
    .map((p, i) => ({ p, i }))
    .sort((a, b) => (located ? byDistance(a.p, b.p) : 0) || byName(a.p, b.p) || a.i - b.i)
    .map(({ p }) => p);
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

/** Location, then what to show. Prepay and Pay share the shell. */
function ListFilters({
  kind,
  open,
  show,
  onShow,
  onClose,
}: {
  kind: ListKind;
  open: boolean;
  show: ShowId;
  onShow: (id: ShowId) => void;
  onClose: () => void;
}) {
  const options = kind === "prepay" ? PREPAY_SHOWS : PAY_SHOWS;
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
          {options.map((o) => (
            <FilterChoice key={o.id} on={show === o.id} label={o.label} onPick={() => onShow(o.id)} />
          ))}
        </section>
      </div>
    </LocalDialog>
  );
}

export function PlaceList({
  kind,
  places: all,
  failed,
  loc,
  onUseLocation,
  onNotNow,
  onRefresh,
  onPick,
}: {
  kind: ListKind;
  /** Nearest first; null while they load. */
  places: PayPlace[] | null;
  failed: boolean;
  loc: Loc;
  onUseLocation: () => void;
  onNotNow: () => void;
  onRefresh: () => void;
  onPick: (placeId: string) => void;
}) {
  const supabase = useBrowserSupabase();
  const [query, setQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [show, setShow] = useState<ShowId>("all");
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
  const matches = (places ?? []).filter((p) => passesShow(p, kind, show));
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
    <div className="flex min-h-0 flex-1 flex-col" data-pay-list={kind}>
      {/* SEARCH, THEN FILTERS, THEN THE LIST (Pato, 2026-11-25, MESITA-4973).
          An empty bar is the nearby table. Typing searches every place
          (MESITA-4975). Filters hold the location and what the table
          shows (no sort since MESITA-5134: nearest first, by name without a
          location). The controls share the title's 16px inset
          (MESITA-4978). The column bar stays full width. */}
      <div className="border-border bg-card flex shrink-0 flex-col gap-2 border-b px-4 pt-3 pb-3">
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
          kind={kind}
          open={filtersOpen}
          show={show}
          onShow={setShow}
          onClose={() => setFiltersOpen(false)}
        />
      </div>
      {/* FOR THE MOMENT (Pato, 2026-11-26, MESITA-5005): a yellow warning between the title and the black column bar, on Prepay and on Pay. */}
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
        <SearchHits hits={hits} searching={searching} error={searchError} query={trimmed} onPick={onPick} />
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
        <RowsSkeleton kind={kind} />
      ) : places.length === 0 ? (
        <p className="text-muted-foreground px-3.5 py-4 text-sm">
          {loc.state !== "on" ? "Turn on location to see places near you" : "No Mesita place near you"}
        </p>
      ) : shown.length === 0 ? (
        <p className="text-muted-foreground px-3.5 py-4 text-sm">
          No place matches this filter
        </p>
      ) : (
        // A PLACE TABLE (Pato, 2026-11-24, MESITA-4844: "this looks like three
        // different buttons ... it must look like place selector"): one row
        // per place, one tap; plain columns, no boxes.
        <div data-pay-places>
          {kind === "prepay" ? (
            <div className={cn(PREPAY_GRID, HEAD_BAR, "h-11")} aria-hidden data-pay-head-row>
              <span className="pl-2.5 text-base max-[374px]:text-sm">Place</span>
              {prepayHeads(places[0]?.currency).map((h) => (
                <span key={h} className="text-center text-base tabular-nums max-[374px]:text-sm">
                  {h}
                </span>
              ))}
              <span />
            </div>
          ) : (
            <div className={cn(PAY_GRID, HEAD_BAR, "min-h-11 py-1.5")} aria-hidden data-pay-head-row>
              <span className="pl-4 text-base max-[374px]:text-sm">Place</span>
              <span className={PAY_OFFERS}>
                <span className="text-center leading-tight">
                  Accepts
                  <br />
                  Credits
                </span>
                {/* "Cashback on Bill" (Pato, 2026-11-27, MESITA-5089): the share of
                    the bill that comes back, two lines like Accepts Credits. */}
                <span className="text-center leading-tight">
                  Cashback
                  <br />
                  on Bill
                </span>
              </span>
            </div>
          )}
          <div className="divide-border border-border divide-y border-b">
            {shown.map((p) => (
              <PlaceRow key={p.place_id} p={p} onPick={onPick} kind={kind} />
            ))}
          </div>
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
  if (searching && hits.length === 0) return <RowsSkeleton kind="pay" />;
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

/** Prepay's columns (Pato, 2026-11-24, MESITA-4845), a › ending every row
 *  (MESITA-4848): the package's three sizes in the place's currency
 *  (MESITA-5134: MX$100 · 1,000 · 10,000; US$ and CA$ 5 · 50 · 500, the
 *  server's VOUCHER_PRICE_CENTS). Column names only: every amount a guest
 *  pays is the server's catalog line on the Offers page. */
const PREPAY_SIZES: Record<string, readonly [number, number, number]> = {
  MXN: [100, 1_000, 10_000],
  USD: [5, 50, 500],
  CAD: [5, 50, 500],
};
export function prepayHeads(currency: string | null | undefined): string[] {
  const sizes = PREPAY_SIZES[(currency ?? "MXN").toUpperCase()] ?? PREPAY_SIZES.MXN;
  return sizes.map((n) => `$${n.toLocaleString("en-US")}`);
}

/** The bonus in each column for this guest (MESITA-5134): the $100 cell is
 *  Welcome's +50% while it sells to this guest here (signed out included),
 *  else Small's +10%; a column not on sale is null (a gray dash). */
export function prepayBonuses(p: Pick<PayPlace, "offers" | "vouchers_on_sale">): (number | null)[] {
  const o = p.offers;
  if (!o || !prepayOnSale({ sell: o.sell, vouchers_on_sale: p.vouchers_on_sale })) return VOUCHERS_SHOWN.map(() => null);
  return VOUCHERS_SHOWN.map((k) => {
    const key = k === "voucher_200" && welcomeHidesSmall(o.sell) ? "voucher_welcome" : k;
    if (!o.sell.includes(key)) return null;
    const pct = voucherPct(o, key);
    return pct > 0 ? pct : null;
  });
}
const PREPAY_GRID = "grid w-full grid-cols-[46%_repeat(3,minmax(0,1fr))_1.5rem] items-center";
/** Pay is the name, then Accepts Credits and Cashback (Pato, 2026-11-25,
 *  MESITA-4976; Cashback back and Discount gone 2026-11-27, MESITA-5067).
 *  The gaps between those boxes match the 16px from the last box to the
 *  sheet edge, the same inset as the title and the search row (MESITA-4979). */
const PAY_GRID = "grid w-full grid-cols-[minmax(0,1fr)_auto] items-center";
const PAY_OFFERS = "grid grid-cols-[repeat(2,4rem)] gap-4 pr-4";
/** The bar that names Place and the three offers. Dark, on both lists. */
const HEAD_BAR = "bg-foreground text-background sticky top-0 z-10 text-xs font-semibold";

/** THE HIGHER THE BONUS, THE DARKER ITS PURPLE (Pato, 2026-11-24, MESITA-4860:
 *  "that way we can quickly spot the high bonuses"): Prepay's purple in four
 *  steps, by the percent itself, so a shade means the same in every row. */
function bonusShade(pct: number): string {
  if (pct >= 50) return "bg-[#352CB8] text-white";
  if (pct >= 40) return "bg-[#635BFF] text-white";
  if (pct >= 20) return "bg-[#BDB9FF] text-indigo-950";
  return "bg-[#E6E4FF] text-indigo-950";
}

/** A place, one row, the one button. */
function PlaceRow({ p, onPick, kind }: { p: PayPlace; onPick: (placeId: string) => void; kind: ListKind }) {
  return kind === "prepay" ? <PrepayRow p={p} onPick={onPick} /> : <PayRow p={p} onPick={onPick} />;
}

/** The bonus of each voucher it sells. No sale is a gray dash, not 0%
 *  (MESITA-4989): a dash means there is no prepayment. There is no 0% prepay. */
function PrepayRow({ p, onPick }: { p: PayPlace; onPick: (placeId: string) => void }) {
  const name = p.name ?? "A Mesita place";
  const bonuses = prepayBonuses(p);
  const heads = prepayHeads(p.currency);
  const spoken = [name, ...bonuses.map((pct, i) => (pct ? `${heads[i]}, +${pct}% bonus` : null))];
  return (
    <button
      type="button"
      onClick={() => onPick(p.place_id)}
      aria-label={spoken.filter(Boolean).join(", ")}
      className={cn(PREPAY_GRID, "hover:bg-muted/60 min-h-14 py-2 text-left transition-colors")}
      data-pay-pick-place
    >
      <span className="flex min-w-0 items-center gap-2 pr-1 pl-2.5">
        <PlacePhoto place={p} className="h-9 w-9 max-[359px]:hidden" />
        {/* The name alone, no address (Pato, 2026-11-24, MESITA-4861). */}
        <span className="line-clamp-2 min-w-0 text-sm leading-tight font-semibold">{name}</span>
      </span>
      {bonuses.map((pct, i) => (
        <span key={VOUCHERS_SHOWN[i]} className="flex justify-center">
          {pct ? (
            <span className={cn("flex h-11 w-11 items-center justify-center rounded-full text-xs font-semibold tabular-nums max-[359px]:h-10 max-[359px]:w-10", bonusShade(pct))}>
              +{pct}%
            </span>
          ) : (
            <span className={cn("flex h-11 w-11 items-center justify-center rounded-full text-base font-semibold max-[359px]:h-10 max-[359px]:w-10", EMPTY_BOX)}>
              –
            </span>
          )}
        </span>
      ))}
      <ChevronRight className="text-muted-foreground h-4 w-4" strokeWidth={2.25} aria-hidden />
    </button>
  );
}

/** PAY IS TWO COLUMNS (Pato, 2026-11-27, MESITA-5067: Prepay is the
 *  business, Cashback is the first step, Discount is gone): the name, then
 *  Accepts Credits and Cashback. The gap between those boxes is the same
 *  16px as the space from the last box to the right edge (MESITA-4979). The
 *  header stays dark. Yes is blue, the percent that is on is shaded, No and
 *  0% are gray (MESITA-4977). Cashback accepts credits. The row selects the
 *  place. */
function PayRow({ p, onPick }: { p: PayPlace; onPick: (placeId: string) => void }) {
  const name = p.name ?? "A Mesita place";
  const cashback = payPlaceCashbackBps(p) / 100;
  const accepts = cashback > 0 || p.credits_ok === true;
  return (
    <button
      type="button"
      onClick={() => onPick(p.place_id)}
      aria-label={`Select ${name}, Accepts Credits ${accepts ? "Yes" : "No"}, Cashback ${cashback}%`}
      className={cn(PAY_GRID, "hover:bg-muted/60 min-h-[72px] py-2 text-left transition-colors")}
      data-pay-pick-place
    >
      <span className="flex min-w-0 items-center gap-2 pr-4 pl-4">
        <PlacePhoto place={p} className="h-12 w-12 max-[359px]:hidden" />
        <span className="line-clamp-2 min-w-0 text-sm leading-tight font-semibold">{name}</span>
      </span>
      <span className={PAY_OFFERS}>
        <PayCell className={accepts ? "bg-[#BFDBFE] text-blue-950" : EMPTY_BOX}>{accepts ? "Yes" : "No"}</PayCell>
        <PayCell className={cashback > 0 ? offerShade(cashback) : EMPTY_BOX}>{`${cashback}%`}</PayCell>
      </span>
    </button>
  );
}

/** A cashback percent that is on: deeper green for more. */
function offerShade(pct: number): string {
  if (pct >= 20) return "bg-[#00D66F] text-neutral-950";
  if (pct >= 10) return "bg-[#85EDB6] text-neutral-950";
  return "bg-[#D3F8E2] text-neutral-950";
}

/** No, and a percent that is off. Gray, so it stays a box on the white row. */
const EMPTY_BOX = "bg-muted text-muted-foreground";

function PayCell({ children, className }: { children: string; className: string }) {
  return (
    <span className={cn("flex h-11 w-full items-center justify-center rounded-xl text-sm font-semibold tabular-nums", className)} aria-hidden>
      {children}
    </span>
  );
}

function RowsSkeleton({ kind }: { kind: ListKind }) {
  return (
    <div className="border-border divide-border divide-y border-b" aria-busy>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className={cn("flex items-center px-3.5", kind === "pay" ? "h-[72px] gap-3" : "h-14 gap-2.5")}>
          <Skeleton className={cn("shrink-0 rounded-full", kind === "pay" ? "h-12 w-12" : "h-9 w-9")} />
          <Skeleton className="h-4 w-32" />
          <Skeleton className={cn("ml-auto", kind === "pay" ? "h-12 w-28 rounded-xl" : "h-4 w-28")} />
        </div>
      ))}
    </div>
  );
}
