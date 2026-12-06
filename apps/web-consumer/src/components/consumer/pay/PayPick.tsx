"use client";

import { useEffect, useRef, useState } from "react";
import { Lightbulb, MapPin, Percent, QrCode } from "lucide-react";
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
import { checkoutOn, money, type PayPlace } from "@/lib/api/wallet";
import { useT } from "@/i18n/useT";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import { href } from "@/lib/routes/href";
import { PlacePhoto } from "./pay-common";
import { PAY_FILL, type PayModal } from "./pay-sections";
import type { Loc } from "./pay-location";
import { usePayPlaceCheckout, usePayPlacePages, usePlaceOffers } from "./use-pay-places";
import { say } from "@/i18n/say";

// PREPAY OR PAY, ONE LIST (Pato, 2026-11-29, MESITA-5197: "Prepay and Pay
// must be the same page, entered from two different buttons ... searchbar
// and list of places ... filters is not necessary"; design BC1 of five): the
// search, then a white card per place on a grey ground (MESITA-5249): the
// photo, the name and the guest's credits; on Buy Credits the four rates and
// one Buy Credits button, on Pay Bill a big Pay with Buy Credits at its left.
// Grey boxes inside a bordered card before (MESITA-5200..5247).
// Places the guest holds credits at come first, then nearest. This was
// tiles over a plain list with Pay Bill straight to the QR (MESITA-5194),
// two lists (MESITA-4838), a sheet (MESITA-4232), /wallet/buy (MESITA-4597),
// Nearby Offers (MESITA-4765) and /pay/pick (MESITA-4837).

/** THREE BOXES (MESITA-6212: Welcome is gone for the MVP): Small · Medium ·
 *  Big, by name, not amount; the price is the server's catalog line on
 *  Offers. One list: a card's boxes and the vouchers that count as "it
 *  sells". Four with Welcome first under MESITA-5178. */
const TILES = ["voucher_200", "voucher_1000", "voucher_5000"] as const;
const TILE_NAMES = ["Small", "Medium", "Big"] as const;

/** Prepay is on sale here (the server's flag, MESITA-5134) and it sells at
 *  least one of the four. */
function sellsOne(sell: readonly string[] | null | undefined, onSale: boolean | undefined): boolean {
  if (!sell || !prepayOnSale({ sell: [...sell], vouchers_on_sale: onSale })) return false;
  return TILES.some((k) => sell.includes(k));
}

function sellsOneVoucher(p: PayPlace): boolean {
  return sellsOne(p.offers?.sell, p.vouchers_on_sale);
}

/** The place's bonus per box; null where it sells nothing for it. */
function placeBonuses(p: PayPlace): (number | null)[] {
  const sells = sellsOneVoucher(p);
  return TILES.map((k) => {
    if (!sells || p.offers?.sell.includes(k) !== true) return null;
    const pct = voucherPct(p.offers, k);
    return pct > 0 ? pct : null;
  });
}

/** WHERE IT IS, ONE LINE (Pato, 2026-11-30, MESITA-5256: "add the location
 *  too below the place name ... imagine a franchise"): "350 m · Av. Garza
 *  Sada 2501", so two branches of one name can be told apart. The distance
 *  alone, the address alone, or null with neither. */
function placeWhere(p: Pick<PayPlace, "distance_m" | "address">): string | null {
  const m = p.distance_m;
  const far = m === null || m === undefined ? null : m < 1000 ? `${Math.round(m)} m` : `${m < 10000 ? (m / 1000).toFixed(1) : Math.round(m / 1000)} km`;
  const address = p.address?.trim() || null;
  return far && address ? `${far} · ${address}` : (far ?? address);
}

/** The place's Offers, the picked voucher chosen there when the guest can buy it. */
export function prepayPath(placeId: string, pick: string | null): string {
  const base = href("placeOffers", { id: placeId }, { rewards: "prepayment" });
  return pick ? `${base}${base.includes("?") ? "&" : "?"}pick=${encodeURIComponent(pick)}` : base;
}

export function PlaceList({
  door,
  open,
  loc,
  onUseLocation,
  onNotNow,
  onPick,
  onPay,
}: {
  /** The list is on screen: nothing is read while it is closed (MESITA-5312). */
  open: boolean;
  loc: Loc;
  onUseLocation: () => void;
  onNotNow: () => void;
  /** Prepay: the place and the box tapped (null: its Offers, nothing picked). */
  onPick: (placeId: string, pick: string | null) => void;
  /** Pay Bill: the QR for this place. */
  onPay: (placeId: string) => void;
  /** The tile that opened the list: it sets the order (MESITA-5207). */
  door: PayModal;
}) {
  const t = useT();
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
  // EVERY PLACE ON BOTH PAGES (Pato, 2026-11-30, MESITA-5243: "list all
  // places in buy credits"); MESITA-5224 listed only the sellers. Sellers
  // lead on Buy Credits, credit on Pay Bill (the server's order, MESITA-5312).
  // ONE BATCH AT A TIME FROM THE SERVER (Pato, 2026-11-30, MESITA-5312: "you
  // are actually loading all the instances and that is wrong"): the door's
  // lane (Buy Credits Inorganic, Pay Bill Inorganic) sets the Batch size; the
  // next batch is read when the foot comes into view. A new door starts over.
  const pages = usePayPlacePages(lat !== null && lng !== null ? { lat, lng } : null, open ? (door === "pay" ? "pay" : "credits") : null);
  const places = pages.places;
  const failed = pages.failed;
  const onRefresh = pages.refresh;
  const shown = places ?? [];
  const hasMore = pages.hasMore;
  const loadMore = pages.more;
  const footRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = footRef.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) loadMore();
    }, { rootMargin: "400px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadMore, shown.length]);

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
        setSearchError(err instanceof EFError && err.status === 502 ? say("pay.pick.searchDown") : say("pay.pick.searchFailed"));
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
            placeholder={t("pay.pick.searchPlace")}
            label={t("pay.pick.searchPlace")}
          />
        </div>
      </div>
      {/* FOR THE MOMENT (Pato, 2026-11-26, MESITA-5005): a yellow warning over the places. */}
      <p className="flex shrink-0 items-start gap-2 border-b border-amber-400 bg-amber-200 px-4 py-3 text-sm font-semibold text-amber-950" data-pay-test-banner>
        <Lightbulb className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden />
        {/* THE TIP, BOTH PAGES (Pato, 2026-11-29, MESITA-5225: "in the yellow
            thing write the tip"); the test-mode line before. */}
        <span>{t("pay.pick.tip")}</span>
      </p>
      <section className="mb-[max(0.5rem,env(safe-area-inset-bottom))] flex min-h-0 flex-1 flex-col" aria-label="Places" data-pay-list-box>
      <div className="bg-muted text-foreground flex min-h-0 flex-1 flex-col overflow-hidden">
      <KeptScroll className="scrollbar-hide min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {loc.state === "prime" ? (
        <div className="border-border border-b px-3.5 py-3">
          <p className="flex items-center gap-2 text-base font-semibold">
            <MapPin className="h-4 w-4 shrink-0" aria-hidden />
            {t("pay.pick.seeNearby")}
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
          {t("pay.pick.locationBlocked")}
        </p>
      ) : null}
      {querying ? (
        <SearchHits door={door} hits={hits} places={places ?? []} searching={searching} error={searchError} query={trimmed} onPick={onPick} onPay={onPay} />
      ) : places === null && failed ? (
        <div className="px-3.5 py-4">
          <EmptyState
            inline
            icon={QrCode}
            title={t("pay.pick.loadFailed")}
            description={t("pay.checkConnection")}
            action={{ label: "Try again", onClick: onRefresh }}
          />
        </div>
      ) : places === null || (loc.state === "asking" && places.length === 0) ? (
        <RowsSkeleton />
      ) : places.length === 0 ? (
        <p className="text-muted-foreground px-3.5 py-4 text-sm">
          {loc.state !== "on" ? t("pay.pick.turnOnLocation") : t("pay.pick.noneNearby")}
        </p>
      ) : (
        <div className={CARDS} data-pay-places>
          {shown.map((p) => (
            <PlaceCard key={p.place_id} p={p} door={door} onPick={onPick} onPay={onPay} />
          ))}
          {hasMore ? <div ref={footRef} className="h-px" aria-hidden data-pay-more /> : null}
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
 *  place is a box with Buy Credits once its own offers read says it sells
 *  (MESITA-6053; "No offers" when it sells none), or on Pay Bill with Pay
 *  once its own checkout flag says yes (MESITA-5782). A Google-only row
 *  stays, with a mark and no way to add it. */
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
  const t = useT();
  if (searching && hits.length === 0) return <RowsSkeleton />;
  if (error && hits.length === 0) {
    return (
      <p className="text-muted-foreground px-3.5 py-4 text-sm" role="alert">
        {error}
      </p>
    );
  }
  if (hits.length === 0) {
    return <p className="text-muted-foreground px-3.5 py-4 text-sm">{t("pay.pick.noMatch", { query })}</p>;
  }
  return (
    <div className={CARDS} data-pay-search-hits>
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
  const t = useT();
  // ASK BEFORE PAY (Pato, 2026-12-04, MESITA-5782): a hit is not in the
  // loaded list, so on Pay Bill its flag is read first. Loading or a failed
  // read: no button; false: "No checkout here"; true: Pay. A FAILED READ
  // SAYS SO (MESITA-5908): a gray note under the name and a Try again that
  // asks once more; an answer is kept per place, so typing never re-asks.
  const { ok: checkout, failed: checkoutFailed, retry: retryCheckout } = usePayPlaceCheckout(id && door === "pay" ? id : null);
  // NO OFFERS, NO BUY CREDITS (MESITA-6053): on Buy Credits the hit's offers
  // are read first. Loading: no button; sells none: "No offers" under the
  // name, as a listed card says it; a failed read keeps Buy Credits, whose
  // Offers page reads the place again and says what is on sale.
  const { offers, failed: offersFailed } = usePlaceOffers(id && door !== "pay" ? id : null);
  const sells = offers ? sellsOne(offers.sell, offers.vouchers_on_sale) : null;
  return (
    <article className={CARD} data-pay-search-hit>
      <div className="flex min-h-12 min-w-0 items-center gap-3">
        <PlacePhoto place={{ photo: hitPhoto(hit), name: hit.mainText }} className="h-12 w-12" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold">{hit.mainText}</span>
          {hit.secondaryText ? <span className="text-muted-foreground block truncate text-sm">{hit.secondaryText}</span> : null}
          {id && door === "pay" && checkout === false ? (
            <span className="text-muted-foreground block text-sm leading-tight" data-pay-no-checkout>{t("pay.noCheckout")}</span>
          ) : null}
          {id && door !== "pay" && sells === false ? (
            <span className="text-muted-foreground block text-sm leading-tight" data-pay-no-offers>{t("pay.pick.noOffers")}</span>
          ) : null}
          {id && door === "pay" && checkoutFailed ? (
            <span className="text-muted-foreground block text-sm leading-tight" data-pay-checkout-failed>{t("pay.checkoutReadFailed")}</span>
          ) : null}
        </span>
        {id ? null : (
          <span className="type-label bg-muted text-muted-foreground shrink-0 rounded-xl px-2 py-1.5 text-center leading-tight font-semibold" data-pay-not-on-mesita>
            {t("pay.pick.notOn")}
            <br />
            Mesita
          </span>
        )}
      </div>
      {id ? (
        door === "pay" ? (
          checkout === true ? (
            <div className="flex">
              <PayBox name={hit.mainText} onPay={() => onPay(id)} />
            </div>
          ) : checkoutFailed ? (
            <button type="button" onClick={retryCheckout} className={cn(BTN, "bg-muted text-foreground w-full")} data-pay-checkout-retry>
              {t("pay.checkoutRetry")}
            </button>
          ) : null
        ) : sells === true || offersFailed ? (
          <BuyCredits name={hit.mainText} onBuy={() => onPick(id, null)} />
        ) : null
      ) : null}
    </article>
  );
}

/** WHITE CARDS ON A GREY GROUND, BOTH LISTS (Pato, 2026-11-30, MESITA-5249:
 *  "design a better layout or grid for prepay and pay"; the mock he approved):
 *  one white card per place, 12px off the sides, between cards and inside. No
 *  border and no grey box inside a card: the ground is the contrast. Before:
 *  grey name and credits boxes in a bordered card (MESITA-5246/5247). */
const CARDS = "flex flex-col gap-3 p-3";
const CARD = "bg-card flex flex-col gap-3 rounded-2xl p-3";
/** ONE GRID (Pato, 2026-11-30, MESITA-5263: "black button and green button
 *  must be same height … imagine there is an imaginary grid"): every box on a
 *  card, tier or button, is one 44px row with 12px corners, 8px apart. */
const ROW = "h-11 rounded-xl";
/** A card's button: one 44px grid row, still a full touch target. */
const BTN = "flex h-11 min-w-0 items-center justify-center gap-2 rounded-xl text-base font-semibold transition active:opacity-80";
/** PAY, THE BIG ONE (MESITA-5249): the Pay page's Pay Bill tile, the same
 *  sky and ink (Pato, 2026-11-30, MESITA-5251: "same blue too"), so no ring
 *  inside (MESITA-5200's): it darkened the edge into another blue. The QR
 *  for this place; it takes the row's spare width, or two thirds of it beside
 *  Buy Credits (`share`; Pato, 2026-11-30, MESITA-5293: "make buy credits 33%
 *  and pay bill 66%"). */
function PayBox({ name, onPay, share = false }: { name: string; onPay: () => void; share?: boolean }) {
  return (
    <button
      type="button"
      onClick={onPay}
      aria-label={`Pay bill at ${name}`}
      className={cn(BTN, PAY_FILL.pay, share ? "flex-[2]" : "flex-1")}
      data-pay-box="pay"
    >
      <QrCode className="h-5 w-5" strokeWidth={2.25} aria-hidden />
      Pay
    </button>
  );
}

/** BUY CREDITS, ONE SOLID BUTTON (Pato, 2026-11-30, MESITA-5246: "offers must
 *  say Buy Credits"), into the place's Offers. Full width on Buy Credits; on
 *  Pay Bill the smaller one at Pay's LEFT (MESITA-5249: "buy credits must be
 *  at the left in pay bill"), one third of the row to Pay's two (MESITA-5293). The Pay page's Buy Credits tile, the same green
 *  and ink (MESITA-5251: "must be same green than buy credits in pay page");
 *  a deep green with white type under MESITA-5247. On Buy Credits the
 *  full-width one is black, so the green belongs to the tiers (MESITA-5251:
 *  "maybe make the buy credits button black here"). */
function BuyCredits({ name, onBuy, side = false }: { name: string; onBuy: () => void; side?: boolean }) {
  return (
    <button
      type="button"
      onClick={onBuy}
      aria-label={`Buy credits at ${name}`}
      className={cn(BTN, side ? cn(PAY_FILL.prepay, "min-w-max flex-1 px-2 whitespace-nowrap") : "bg-foreground text-background w-full")}
      data-pay-box="offers"
    >
      {/* THE PERCENT, AS PAY HAS ITS QR (Pato, 2026-12-04, MESITA-5539,
          Genesis B7: "the blue Pay button has an icon and the green Buy
          Credits button has none. Give Buy Credits an icon too; the percent
          icon from the big card"): the Pay page's Buy Credits tile's mark,
          Pay's size. With it the button needs 134px and a third of the row
          is 106px on a 375px phone, so it is never narrower than its mark
          and words (`min-w-max`) and Pay takes the rest; one third to
          Pay's two (MESITA-5293) wherever the row is wide enough. */}
      {side ? <Percent className="h-5 w-5" strokeWidth={2.25} aria-hidden /> : null}
      Buy Credits
    </button>
  );
}

/** WHO: the photo, the name on two lines, the credits at the right, the same
 *  on both lists (MESITA-5249). Credits on every card, $0 too (MESITA-5221):
 *  above $0 in semibold ink, $0 in plain muted type, never a box. */
function Who({ p, name, note = null, noteMark = "no-offers" }: { p: PayPlace; name: string; note?: string | null; noteMark?: "no-offers" | "no-checkout" }) {
  const cents = p.available_cents ?? 0;
  const where = placeWhere(p);
  return (
    <div className="flex min-h-12 items-center gap-3">
      <PlacePhoto place={p} className="h-12 w-12" />
      <div className="min-w-0 flex-1">
        {/* Two lines, then the ellipsis (MESITA-5214). */}
        <h3 className="line-clamp-2 text-base leading-tight font-semibold">{name}</h3>
        {/* Where it is, on both lists (MESITA-5256); one line, then the ellipsis. */}
        {where ? <p className="text-muted-foreground truncate text-sm leading-tight" data-pay-where>{where}</p> : null}
        {note ? (
          <p className="text-muted-foreground text-sm leading-tight" data-pay-no-offers={noteMark === "no-offers" ? "" : undefined} data-pay-no-checkout={noteMark === "no-checkout" ? "" : undefined}>
            {note}
          </p>
        ) : null}
      </div>
      <div className="shrink-0 text-right leading-tight" data-pay-credits-here>
        <span className={cn("block text-base tabular-nums", cents > 0 ? "font-semibold" : "text-muted-foreground")}>{money(cents, p.currency)}</span>
        <span className="text-muted-foreground block text-sm">credits</span>
      </div>
    </div>
  );
}

/** A PLACE (MESITA-5249): one white card. Pay Bill: who, then Buy Credits
 *  (where it sells) at the left of a big Pay. Buy Credits: who, the rates,
 *  one Buy Credits button; a place that sells nothing is who alone, with "No
 *  offers" under its name. */
function PlaceCard({
  p,
  door,
  onPick,
  onPay,
}: {
  p: PayPlace;
  /** Pay Bill: Pay, and Buy Credits where it sells. Buy Credits: the rates, no Pay (MESITA-5224). */
  door: PayModal;
  onPick: (placeId: string, pick: string | null) => void;
  onPay: (placeId: string) => void;
}) {
  const name = p.name ?? "A Mesita place";
  const bonuses = placeBonuses(p);
  const sellsAny = bonuses.some((b) => b !== null);
  const t = useT();
  if (door === "pay") {
    // "MUST BE VISIBLE BUT MUST NOT WORK" (Pato, 2026-11-30, MESITA-5327): a
    // place without checkout stays listed with no Pay. NO CHECKOUT HERE
    // (Pato, 2026-12-04, MESITA-5782): the gray line under its name, where
    // Buy Credits says "No offers", and the server's `checkout_ok` decides
    // (Pay Bill on), `outside_ok` only from an older server (`checkoutOn`).
    // The order is the server's: checkout places first (MESITA-5732).
    const payable = checkoutOn(p);
    return (
      <article className={CARD} aria-label={name} data-pay-pick-place>
        <Who p={p} name={name} note={payable ? null : t("pay.noCheckout")} noteMark="no-checkout" />
        {payable || sellsAny ? (
          <div className="flex gap-2">
            {sellsAny ? <BuyCredits name={name} onBuy={() => onPick(p.place_id, null)} side /> : null}
            {payable ? <PayBox name={name} onPay={() => onPay(p.place_id)} share={sellsAny} /> : null}
          </div>
        ) : null}
      </article>
    );
  }
  return (
    <article className={CARD} aria-label={name} data-pay-pick-place>
      {/* "IF NO OFFERS JUST MENTION NO OFFERS" (Pato, 2026-11-30, MESITA-5249):
          two small words under the name, no line of its own and no button. */}
      <Who p={p} name={name} note={sellsAny ? null : t("pay.pick.noOffers")} />
      {/* THE TIERS, SUPER VISIBLE (Pato, 2026-11-30, MESITA-5251: "the tiers
          must be more visible, use colors"): each one it sells is a solid
          green box, the tile's green, with the percent big and bold; one it
          does not sell is a grey box with a dash (MESITA-5255: "if no
          available, put the box gray"; no box before). Read, not tapped
          (MESITA-5246). One green for the four (MESITA-5234). The button
          under them is black, so green means a tier here. Smaller text
          (Pato, 2026-11-30, MESITA-5278: "make text here smaller"). */}
      {sellsAny ? (
        <div className="flex flex-col gap-2">
          <dl className="grid grid-cols-3 gap-2" aria-label={`Bonus at ${name}`}>
            {TILES.map((k, i) => {
              const pct = bonuses[i];
              return (
                <div
                  key={k}
                  className={cn("flex flex-col items-center justify-center leading-tight", ROW, pct === null ? "bg-muted text-muted-foreground" : PAY_FILL.prepay)}
                  data-pay-rate={k}
                >
                  <dt className={cn("text-xs leading-none", pct === null ? null : "font-semibold")}>{TILE_NAMES[i]}</dt>
                  <dd className={cn("mt-1 tabular-nums leading-none", pct === null ? "text-sm" : "text-base font-bold")}>{pct === null ? "–" : `+${pct}%`}</dd>
                </div>
              );
            })}
          </dl>
          <BuyCredits name={name} onBuy={() => onPick(p.place_id, null)} />
        </div>
      ) : null}
    </article>
  );
}

function RowsSkeleton() {
  return (
    <div className={CARDS} aria-busy>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className={CARD}>
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className={cn(ROW, "w-full")} />
        </div>
      ))}
    </div>
  );
}
