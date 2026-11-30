"use client";

import { useEffect, useRef, useState } from "react";
import { Lightbulb, MapPin, QrCode } from "lucide-react";
import { KeptScroll } from "@/components/consumer/nav/KeptScroll";
import { BAR } from "@/components/consumer/search/header-classes";
import { SearchBar } from "@/components/consumer/search/SearchBar";
import { EmptyState } from "@/components/shared/EmptyState";
import { Skeleton } from "@/components/shared/Skeleton";
import { Button } from "@/components/ui/button";
import { newSessionToken } from "@/components/consumer/search/search-utils";
import { prepayOnSale, voucherPct } from "@mesita/place-profile/lib/offers";
import { EFError } from "@/lib/api/_invoke";
import { apiSuggestPlacesWithIdle, type PlacePrediction } from "@/lib/api/places";
import { money, type PayPlace } from "@/lib/api/wallet";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import { placeOffersPath } from "@/lib/consumer-route-contract";
import { PlacePhoto } from "./pay-common";
import { PAY_FILL, type PayModal } from "./pay-sections";
import type { Loc } from "./pay-location";

// PREPAY OR PAY, ONE LIST (Pato, 2026-11-29, MESITA-5197: "Prepay and Pay
// must be the same page, entered from two different buttons ... searchbar
// and list of places ... filters is not necessary"; design BC1 of five): the
// search, then a box per place. Its top row: the photo and name in a grey
// box, the guest's credits in a grey box, and Pay in blue (the QR for that
// place; MESITA-5200, Pato's sketch 2). Under it: Welcome in sky tint
// (MESITA-5198) and Small · Medium · Big in green, each opening the place's
// Offers with that amount picked. A place that sells nothing shows grey dashes and still takes
// Pay. Places the guest holds credits at come first, then nearest. This was
// tiles over a plain list with Pay Bill straight to the QR (MESITA-5194),
// two lists (MESITA-4838), a sheet (MESITA-4232), /wallet/buy (MESITA-4597),
// Nearby Offers (MESITA-4765) and /pay/pick (MESITA-4837).

/** The vouchers a place may sell, Welcome first (MESITA-5178). */
const VOUCHERS_SHOWN = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"] as const;

/** THREE BOXES, NO WELCOME (Pato, 2026-11-29, MESITA-5194: "for prepay just
 *  keep the three offers, don't include welcome"): Small · Medium · Big, by
 *  name, not amount; the price is the server's catalog line on Offers. */
const TILES = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"] as const;
const TILE_NAMES = ["Welcome", "Small", "Medium", "Big"] as const;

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

/** The guest holds credits here: the server's spendable amount, above 0. */
function hasCredits(p: PayPlace): boolean {
  return (p.available_cents ?? 0) > 0;
}

/** YOUR CREDITS FIRST (MESITA-5179's Pay order, now the one list's), then
 *  nearest; without a location, by name. */
export function orderPlaces(list: PayPlace[], located: boolean, door: PayModal = "pay"): PayPlace[] {
  // THE DOOR SETS THE ORDER (Pato, 2026-11-29, MESITA-5207): from Pay Bill
  // your credits lead; from Prepay the places that sell lead.
  const lead = (p: PayPlace) => (door === "pay" ? hasCredits(p) : placeBonuses(p).some((b) => b !== null)) ? 0 : 1;
  return list
    .map((p, i) => ({ p, i }))
    .sort((a, b) => lead(a.p) - lead(b.p) || (located ? byDistance(a.p, b.p) : 0) || byName(a.p, b.p) || a.i - b.i)
    .map(({ p }) => p);
}

/** "$34,756": whole pesos, no cents, no currency word. */
function wholeMoney(cents: number, currency: string): string {
  return money(cents, currency).replace(/MX$/, "").replace(/\.00$/, "");
}

/** The place's bonus per box; null where it sells nothing for it. */
export function placeBonuses(p: PayPlace): (number | null)[] {
  const sells = sellsOneVoucher(p);
  return TILES.map((k) => {
    if (!sells || p.offers?.sell.includes(k) !== true) return null;
    const pct = voucherPct(p.offers, k);
    return pct > 0 ? pct : null;
  });
}

/** The place's Offers, the picked voucher chosen there when the guest can buy it. */
export function prepayPath(placeId: string, pick: string | null): string {
  const base = placeOffersPath(placeId, "prepayment");
  return pick ? `${base}${base.includes("?") ? "&" : "?"}pick=${encodeURIComponent(pick)}` : base;
}

export function PlaceList({
  door,
  places: all,
  failed,
  loc,
  onUseLocation,
  onNotNow,
  onRefresh,
  onPick,
  onPay,
}: {
  /** Nearest first; null while they load. */
  places: PayPlace[] | null;
  failed: boolean;
  loc: Loc;
  onUseLocation: () => void;
  onNotNow: () => void;
  onRefresh: () => void;
  /** Prepay: the place and the box tapped (null: its Offers, nothing picked). */
  onPick: (placeId: string, pick: string | null) => void;
  /** Pay Bill: the QR for this place. */
  onPay: (placeId: string) => void;
  /** The tile that opened the list: it sets the order (MESITA-5207). */
  door: PayModal;
}) {
  const supabase = useBrowserSupabase();
  const [query, setQuery] = useState("");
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
  // EVERY PLACE ON BOTH PAGES (Pato, 2026-11-30, MESITA-5243: "list all
  // places in buy credits"); MESITA-5224 listed only the sellers. Sellers
  // still lead on Buy Credits (orderPlaces).
  const shown = orderPlaces(places ?? [], loc.state === "on", door);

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
    <div className="flex min-h-0 flex-1 flex-col" data-pay-list>
      {/* THE SEARCH, THEN THE PLACES (MESITA-5197; tiles and Filters before).
          An empty bar is the nearby list. Typing searches every place
          (MESITA-4975). The bar shares the title's 16px inset (MESITA-4978). */}
      <div className="border-border bg-card shrink-0 border-b px-4 pt-3 pb-3">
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
      </div>
      {/* FOR THE MOMENT (Pato, 2026-11-26, MESITA-5005): a yellow warning over the places. */}
      <p className="flex shrink-0 items-start gap-2 border-b border-amber-400 bg-amber-200 px-4 py-3 text-sm font-semibold text-amber-950" data-pay-test-banner>
        <Lightbulb className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden />
        {/* THE TIP, BOTH PAGES (Pato, 2026-11-29, MESITA-5225: "in the yellow
            thing write the tip"); the test-mode line before. */}
        <span>Tip: Buy credits before paying bill to get bonus.</span>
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
        <SearchHits door={door} hits={hits} places={places ?? []} searching={searching} error={searchError} query={trimmed} onPick={onPick} onPay={onPay} />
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
      ) : (
        <div className={door === "pay" ? ROWS : CARDS} data-pay-places>
          {shown.map((p) => (
            <PlaceCard key={p.place_id} p={p} door={door} onPick={onPick} onPay={onPay} />
          ))}
        </div>
      )}
      </KeptScroll>
      </div>
      </section>
    </div>
  );
}

/** The typed bar (MESITA-4975): every place, not the nearby list. A Mesita
 *  place the list already holds is its box, the same one; another Mesita
 *  place is a box with See Offers and Pay (its numbers are not read here). A
 *  Google-only row stays, with a mark and no way to add it. */
function SearchHits({
  door,
  hits,
  places,
  searching,
  error,
  query,
  onPick,
  onPay,
}: {
  door: PayModal;
  hits: PlacePrediction[];
  places: PayPlace[];
  searching: boolean;
  error: string | null;
  query: string;
  onPick: (placeId: string, pick: string | null) => void;
  onPay: (placeId: string) => void;
}) {
  if (searching && hits.length === 0) return <RowsSkeleton />;
  if (error && hits.length === 0) return <p className="text-muted-foreground px-3.5 py-4 text-sm">{error}</p>;
  if (hits.length === 0) {
    return <p className="text-muted-foreground px-3.5 py-4 text-sm">No place matches &ldquo;{query}&rdquo;</p>;
  }
  return (
    <div className={door === "pay" ? ROWS : CARDS} data-pay-search-hits>
      {hits.map((hit) => {
        const known = hit.mesitaId ? places.find((p) => p.place_id === hit.mesitaId) : undefined;
        return known ? (
          <PlaceCard key={known.place_id} p={known} door={door} onPick={onPick} onPay={onPay} />
        ) : (
          <SearchHit key={hit.placeId || hit.mesitaId} hit={hit} door={door} onPick={onPick} onPay={onPay} />
        );
      })}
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

function SearchHit({
  hit,
  door,
  onPick,
  onPay,
}: {
  hit: PlacePrediction;
  door: PayModal;
  onPick: (placeId: string, pick: string | null) => void;
  onPay: (placeId: string) => void;
}) {
  const id = hit.mesitaId;
  return (
    <article className={door === "pay" ? ROW : CARD} data-pay-search-hit>
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <PlacePhoto place={{ photo: hitPhoto(hit), name: hit.mainText }} className="h-11 w-11" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold">{hit.mainText}</span>
          {hit.secondaryText ? <span className="text-muted-foreground block truncate text-sm">{hit.secondaryText}</span> : null}
        </span>
        {id ? (
          door === "pay" ? <PayBox name={hit.mainText} onPay={() => onPay(id)} /> : null
        ) : (
          <span className="type-label bg-muted text-muted-foreground shrink-0 rounded-xl px-2 py-1.5 text-center leading-tight font-semibold" data-pay-not-on-mesita>
            Not on
            <br />
            Mesita
          </span>
        )}
      </div>
      {id && door === "prepay" ? <BuyCredits name={hit.mainText} onBuy={() => onPick(id, null)} /> : null}
    </article>
  );
}

/** Buy Credits: a column of cards, 8px off the sides and between; each
 *  place's border stronger than a hairline (Pato, 2026-11-30, MESITA-5246:
 *  "make the borders separating each place stronger"). */
const CARDS = "flex flex-col gap-2 px-2 py-2";
const CARD = "flex flex-col gap-2 rounded-2xl border-2 border-black/15 p-2";
/** PAY BILL, ONE CARD OF ROWS (Pato, 2026-11-30, MESITA-5246: "make this
 *  design a bit cleaner", design A): one white card, a hairline between
 *  places, no grey boxes inside a row. */
const ROWS = "border-border divide-border mx-2 my-2 flex flex-col divide-y overflow-hidden rounded-2xl border";
const ROW = "flex items-center gap-3 p-3";

/** The name and the credits: grey boxes, not buttons (MESITA-5200: "put
 *  credits in a box and name in a box"). */
const INFO_BOX = "bg-muted flex h-14 min-w-0 items-center rounded-xl";

/** PAY, A SUBTLY DIFFERENT BOX (Pato, 2026-11-29, MESITA-5200: "some really
 *  subtle detail to suggest that is different from the others"): the only
 *  solid one, a little rounder (16px vs 12px), with a faint ink ring inside.
 *  It sits beside the name, so it pays THIS place. The QR for this place. */
function PayBox({ name, onPay }: { name: string; onPay: () => void }) {
  return (
    <button
      type="button"
      onClick={onPay}
      aria-label={`Pay bill at ${name}`}
      // One compact button at the row's end (MESITA-5246; the tall square of MESITA-5228 before).
      className={cn(
        PAY_FILL.pay,
        "flex h-11 shrink-0 items-center gap-1.5 rounded-xl px-4 text-sm font-semibold ring-[1.5px] ring-black/15 ring-inset transition active:opacity-80",
      )}
      data-pay-box="pay"
    >
      <QrCode className="h-5 w-5" strokeWidth={2.25} aria-hidden />
      Pay
    </button>
  );
}

/** BUY CREDITS, ONE SOLID BUTTON (Pato, 2026-11-30, MESITA-5246: "offers must
 *  say Buy Credits and must be dark green as the pay page"): the Pay page
 *  tile's green, full width, into the place's Offers. */
function BuyCredits({ name, onBuy }: { name: string; onBuy: () => void }) {
  return (
    <button
      type="button"
      onClick={onBuy}
      aria-label={`Buy credits at ${name}`}
      className={cn(PAY_FILL.prepay, "h-12 w-full rounded-2xl text-base font-semibold ring-[1.5px] ring-black/15 ring-inset transition active:opacity-80")}
      data-pay-box="offers"
    >
      Buy Credits
    </button>
  );
}

/** A PLACE: on Pay Bill a row of the one card (MESITA-5246); on Buy Credits a
 *  card with the name and credits in grey boxes, the rates, and Buy Credits. */
function PlaceCard({
  p,
  door,
  onPick,
  onPay,
}: {
  p: PayPlace;
  /** Pay Bill: the Pay box, no offers. Buy Credits: the offers, no Pay box (MESITA-5224). */
  door: PayModal;
  onPick: (placeId: string, pick: string | null) => void;
  onPay: (placeId: string) => void;
}) {
  const name = p.name ?? "A Mesita place";
  const credits = wholeMoney(p.available_cents ?? 0, p.currency);
  const bonuses = placeBonuses(p);
  const sellsAny = bonuses.some((b) => b !== null);
  const placeBox = (
    <div className={cn(INFO_BOX, "flex-1 gap-2 pr-2.5 pl-1.5")}>
      <PlacePhoto place={p} className="h-10 w-10" />
      {/* Two lines, then the ellipsis (MESITA-5214: "IS OKAY IF YOU JUST TWO LINES FOR THE NAME"). */}
      <h3 className="line-clamp-2 min-w-0 flex-1 text-base leading-tight font-semibold">{name}</h3>
    </div>
  );
  // CREDITS ON EVERY ROW, $0 too (Pato, 2026-11-29, MESITA-5221: "credits
  // per place"), the name box's width on Buy Credits (MESITA-5213), at the
  // left (Pato, 2026-11-30, MESITA-5243: "at the left, not the center").
  const creditsBox = (
    <div className={cn(INFO_BOX, "flex-1 flex-col items-start justify-center px-3 leading-tight")} data-pay-credits-here>
      <span className="text-base font-bold tabular-nums">{credits}</span>
      <span className="text-muted-foreground text-xs">credits</span>
    </div>
  );
  if (door === "pay") {
    // PAY BILL, A ROW (MESITA-5246): photo, name, "$X credits · Buy Credits"
    // in small text (the link only where the place sells, Pato: "don't call
    // it offers call it buy credits"; "No credits" at $0, the
    // credits still on every row as MESITA-5221 asked), Pay at the end.
    const has = (p.available_cents ?? 0) > 0;
    return (
      <article className={ROW} aria-label={name} data-pay-pick-place>
        <PlacePhoto place={p} className="h-11 w-11" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {/* Two lines, then the ellipsis (MESITA-5214). */}
          <h3 className="line-clamp-2 text-base leading-tight font-semibold">{name}</h3>
          <p className="text-muted-foreground text-sm tabular-nums" data-pay-credits-here>
            {has ? (
              <>
                <span className="text-foreground font-semibold">{credits}</span> credits
              </>
            ) : (
              "No credits"
            )}
            {sellsAny ? (
              <>
                {" · "}
                <button
                  type="button"
                  onClick={() => onPick(p.place_id, null)}
                  aria-label={`Buy credits at ${name}`}
                  className="text-foreground font-semibold underline underline-offset-2"
                  data-pay-box="offers-link"
                >
                  Buy Credits
                </button>
              </>
            ) : null}
          </p>
        </div>
        <PayBox name={name} onPay={() => onPay(p.place_id)} />
      </article>
    );
  }
  return (
    <article className={CARD} aria-label={name} data-pay-pick-place>
      <div className="flex gap-1.5">
        {placeBox}
        {creditsBox}
      </div>
      {/* BUY CREDITS, DESIGN D (Pato, 2026-11-30, MESITA-5246: "design D is
          the best one"): the rates as a plain table you read, not buttons (a
          dash for one it does not sell), then one Buy Credits button. A place
          that sells nothing says so, with no table and no button. */}
      {sellsAny ? (
        <>
          <dl className="divide-border border-border grid grid-cols-4 divide-x border-y" aria-label={`Bonus at ${name}`}>
            {TILES.map((k, i) => {
              const pct = bonuses[i];
              return (
                <div key={k} className="flex flex-col items-center gap-0.5 py-2" data-pay-rate={k}>
                  <dt className="text-muted-foreground text-xs">{TILE_NAMES[i]}</dt>
                  <dd className={cn("text-base tabular-nums", pct === null ? "text-muted-foreground/60" : "font-bold text-emerald-700")}>
                    {pct === null ? "–" : `+${pct}%`}
                  </dd>
                </div>
              );
            })}
          </dl>
          <BuyCredits name={name} onBuy={() => onPick(p.place_id, null)} />
        </>
      ) : (
        <p className="text-muted-foreground px-1 pb-0.5 text-sm" data-pay-no-offers>
          No offers yet
        </p>
      )}
    </article>
  );
}

function RowsSkeleton() {
  return (
    <div className={CARDS} aria-busy>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className={CARD}>
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
        </div>
      ))}
    </div>
  );
}
