"use client";

// HOME ON THE WEB (MESITA-6436), imported from the old guest web's
// CatalogRails (MESITA-2517 … MESITA-5436) and cut to what a visitor can do.
// Checked against the phone (apps/mobile discovery: lens-bar, family-strip,
// location-context), which wins where they differ.
//
// THE WEB'S OWN LAYOUT FROM md (MESITA-6611's canvas; MESITA-6480 before
// it): the city lives in the shell's top bar; Home's header (WideHomeHeader)
// scrolls with the cards, all in one 1360px column:
//
//   ( ⌕ Search places in Monterrey ) (📍 Nearby)(⭐ Popular)(😊 Social)
//   (📋)(🏪)(🍽️)(☕) …  Menu, All, the families as circles, a full grid
//   ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐
//   │photo │ │photo │ │photo │ │photo │          as many 260px+ columns as
//   │facts │ │facts │ │facts │ │facts │          the column holds (4 at 1440)
//
// Below md the phone app's bands stay outside the scroller (HomeTopBar, the
// circles row), unchanged.
//
// ONE PLACE IN THE ANSWER: the card draws wide, and on Nearby a row under it
// says that is all so far and offers Popular.
//
// THE QUESTION IS LENS × FAMILY (MESITA-5176): Nearby or Popular, every
// family (All) or one. Each pair asks consumer-catalog-list its own
// `rankMode` and keeps its own ranked answer for the page load
// (lib/catalog-modes.ts): a seed per mode, held until the point moves 300 m.
// RANK ONCE, FILL BY ID (MESITA-3057): the first answer holds every ranked
// id and the first batch of cards; the sentinel under the last card asks for
// the next batch as the visitor scrolls.
//
// Cut from the old screen: the Saved row and its dialog, created and Google
// places opened in place, live tables, the viewer and profile (a visitor is
// always anonymous, so every pool is keyed "anon"), the Social lens (its own
// screen, /home/social, since MESITA-6440), the
// wheel's pull-to-reload on a computer, and the analytics tracker (no new
// tracking on the web; the Premier ad count stays, PremierAdBeacon).
//
// THE LENS IS THE ADDRESS (MESITA-5436): `/` and /home/nearby are Nearby,
// /home/popular is Popular. A tap swaps the address in place
// (history.replaceState), so the screen, its family and its scroll stay.

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Compass, LayoutGrid, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  apiFillAreaPool,
  apiListAreaPool,
  type AreaPool,
  mergeFilledPlaces,
  pageEnd,
  type Place,
} from "@/lib/api/places";
import { EFError } from "@/lib/api/_invoke";
import {
  acceptRank,
  dropModePool,
  modeKey,
  modePoolFor,
  noteHomeSeen,
  readModePool,
  reseedMode,
  seedFor,
  seenForRank,
  subscribeModePools,
  updateModePool,
} from "@/lib/catalog-modes";
import { useHomePoint } from "@/lib/active-location";
import { withUserDistance } from "@/lib/place-distance";
import { FILTERABLE_PLACE_FAMILIES } from "@/lib/place-families";
import { browserSupabase } from "@/lib/supabase/browser";
import { cn, errMsg } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { CategoriesModal } from "./CategoriesModal";
import { RowFallback } from "./DiscoverFallback";
import { EmptyState } from "./EmptyState";
import { HomeBanner } from "./HomeBanner";
import { pairAfter } from "./home-pairs";
import { LocationPicker } from "./LocationPicker";
import { PlaceRowCard } from "./PlaceRowCard";
import { PhoneRowCard } from "./PhoneRowCard";
import { FamilyMark } from "@/lib/family-icons";
import { Wordmark } from "../BrandHeader";
import { ROW_LIST, ROW_SCROLLER } from "./place-grid-classes";
import { Spinner } from "./Spinner";
import { WideHomeHeader } from "./WideHomeHeader";

// The families row (MESITA-6480): one scrolling row of text chips, 40px
// pills with a hairline ring; the chosen one is ink. No pictures. The Menu
// chip, a grid mark and its word, is pinned at the left and opens every
// family. From lg the Round 4 board (MESITA-6573): 34px chips, a #d6d6d6
// ring, 13px semibold words; the chosen one #171717 with white words.
const CHIP =
  "flex h-10 shrink-0 items-center justify-center rounded-full border px-4 text-sm whitespace-nowrap transition outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.97] lg:h-[34px] lg:text-[13px] lg:font-semibold";
const CHIP_OFF = "bg-card border-border text-foreground font-medium hover:bg-fill lg:border-control-border";
const CHIP_ON = "bg-foreground border-foreground text-card font-semibold lg:bg-[#171717] lg:border-[#171717] lg:text-white";

// BELOW md THE ROW IS THE PHONE APP'S (MESITA-6485, MESITA-4410 … 5220): a
// 44px white circle with a hairline ring per family, its flat picture
// inside, the name at 10px under it. On the plum band (MESITA-6657): a
// circle is white at 10% with a white hairline, the chosen one white.
const CAT =
  "flex min-w-14 shrink-0 flex-col items-center gap-0.5 pb-1 type-meta transition active:scale-[0.96] outline-none focus-visible:ring-2 focus-visible:ring-white rounded-lg";
const CAT_EMOJI = "flex h-11 w-11 items-center justify-center rounded-full text-lg leading-none transition";
const CAT_EMOJI_OFF = "border border-white/20 bg-white/10";
const CAT_EMOJI_ON = "border border-white bg-white";
const CAT_NAME = "relative w-full truncate text-center";

// FROM md THE SAME CIRCLES, LARGER, IN A FULL-WIDTH GRID (MESITA-6611's
// canvas, Pato: "utiliza más el espacio"): 60px circles, a 28px picture,
// the 13px name under it, as many 76px+ columns as the column holds, 8px
// apart; the chosen circle ink with a bold ink name. A hairline closes the
// band 24px under it.
const WIDE_CAT =
  "flex min-w-0 flex-col items-center gap-2 rounded-xl outline-none transition focus-visible:ring-2 focus-visible:ring-white active:scale-[0.97]";
const WIDE_CAT_CIRCLE = "flex h-15 w-15 items-center justify-center rounded-full transition";
// On the plum band (MESITA-6655): a circle is white at 10% with a white
// hairline, the chosen one white; the names are white.
const WIDE_CAT_OFF = "border border-white/20 bg-white/10 text-white hover:border-white/60";
const WIDE_CAT_ON = "border border-white bg-white text-[#141414]";
const WIDE_CAT_NAME = "w-full truncate text-center text-[13px]";

/** Every family (the families row's first circle, MESITA-5176). */
export const EVERY_CHIP = "every";
const EVERY_LABEL = "All";

/** The lenses on the web (MESITA-5176): Nearby and Popular rank places
 *  here; Social is its own screen, /home/social (MESITA-6440). The keys are
 *  the old chip keys. */
export const NEAR_CHIP = "near";
export const ALL_CHIP = "all";
export const SOCIAL_LENS = "social";
export type Lens = typeof NEAR_CHIP | typeof ALL_CHIP;
export type HomeLens = Lens | typeof SOCIAL_LENS;
const LENSES: readonly { key: HomeLens; label: string }[] = [
  { key: NEAR_CHIP, label: "home.lens.nearby" },
  { key: ALL_CHIP, label: "home.lens.popular" },
  { key: SOCIAL_LENS, label: "home.lens.social" },
];

/** The lens an address shows: Popular at /home/popular, Nearby anywhere
 *  else Home lives (`/` and /home/nearby). */
export function homeLensOf(pathname: string): Lens {
  return pathname === "/home/popular" ? ALL_CHIP : NEAR_CHIP;
}

/** A lens's own address: Nearby is Home itself, `/`. */
export function homeLensPath(lens: HomeLens): string {
  if (lens === SOCIAL_LENS) return "/home/social";
  return lens === ALL_CHIP ? "/home/popular" : "/";
}

// THE LENS SWITCH, TWO LOOKS BY WIDTH (MESITA-6485). Below md the phone
// app's lens bar: three equal boxes, each with its picture, the chosen one
// ink, the rest white with the hairline ring. From md one small segmented
// control: the chosen segment is white on the grey track. From lg the Round
// 4 board's sizes (MESITA-6573): a #f4f4f4 track, 4px inside, 13px corners;
// 34px tabs, 10px corners, 16px inside, 14px words; the chosen one white,
// bold, with a hairline shadow, the others semibold grey. Below md the bar
// stands 18px under the dark header, the same air as under it to the
// family circles (8px here + the circles' 10px; MESITA-6608).
const SEGMENT =
  "focus-visible:ring-white md:focus-visible:ring-primary flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[10px] border px-2 text-sm font-semibold transition outline-none focus-visible:ring-2 active:scale-[0.97] md:flex-none md:gap-0 md:rounded-[10px] md:border-0 md:px-4 lg:h-[34px]";
const SEGMENT_ON =
  "border-white bg-white text-[var(--brand-pink-950)] md:bg-card md:text-foreground md:shadow-sm lg:bg-white lg:font-bold lg:text-[#171717] lg:shadow-[0_1px_2px_rgba(0,0,0,.08)]";
const SEGMENT_OFF =
  "border-white/45 bg-transparent text-white md:text-muted-foreground md:bg-transparent md:font-medium md:hover:text-foreground lg:font-semibold lg:text-[#5d5d5d]";

/** Nearby · Popular · Social. Nearby and Popular swap in place (`onSelect`)
 *  on the places screen; every other segment is a link to its lens's
 *  address. */
export function HomeLensBar({ lens, onSelect }: { lens: HomeLens; onSelect?: (key: Lens) => void }) {
  const t = useT();
  return (
    <nav
      aria-label={t("home.lens.label")}
      className="flex w-full gap-1 px-2 pt-[18px] pb-2 md:w-auto md:rounded-[10px] md:bg-muted md:p-1 lg:rounded-[10px] lg:bg-soft"
      data-home-lenses
    >
      {LENSES.map((l) => {
        const on = lens === l.key;
        const className = cn(SEGMENT, on ? SEGMENT_ON : SEGMENT_OFF);
        const inner = (
          <>
            {/* A span carries md:hidden: the img's inline display:block would win. */}
            <span className="shrink-0 md:hidden">
              <FamilyMark name={l.key} size={18} />
            </span>
            <span className="truncate">{t(l.label)}</span>
          </>
        );
        const key = l.key;
        if (onSelect && key !== SOCIAL_LENS) {
          return (
            <button key={key} type="button" onClick={() => onSelect(key)} aria-pressed={on} className={className}>
              {inner}
            </button>
          );
        }
        return (
          <Link key={key} href={homeLensPath(key)} aria-current={on ? "page" : undefined} className={className}>
            {inner}
          </Link>
        );
      })}
    </nav>
  );
}

/** HOME'S PHONE TOP BAR (MESITA-6485): the phone app's header (the
 *  wordmark, the location box at the right) over its lens bar. Its callers
 *  draw it below md only since MESITA-6611 (from md the shell's top bar holds
 *  the city and WideHomeHeader the lenses); its md and lg classes are the
 *  Round 4 board's (MESITA-6573), kept for a later wide use. */
export function HomeTopBar({ lens, onSelect }: { lens: HomeLens; onSelect?: (key: Lens) => void }) {
  const t = useT();
  return (
    <div
      className="bg-card flex shrink-0 flex-col md:flex-row md:flex-wrap md:items-center md:gap-x-3 md:gap-y-2 md:px-4 md:pt-3 md:pb-2 lg:justify-between lg:px-8 lg:pt-6 lg:pb-0"
      data-home-header
    >
      <h1 className="sr-only">{t("home.title")}</h1>
      {/* The phone's header row is dark (MESITA-6502); the location box
        keeps its light greys (`.guest-web` again). From md the row is
        `contents`, so only the box is drawn, light as before. */}
      <div className="guest-dark bg-card flex h-14 items-center gap-3 pr-2 pl-4 md:contents">
        <Wordmark className="md:hidden" />
        <div className="guest-web ml-auto flex min-w-0 md:order-2 md:ml-0 lg:ml-auto [&>[data-home-location]]:ml-0 [&>[data-home-location]]:max-w-full">
          <LocationPicker />
        </div>
      </div>
      {/* Below md the lens bar sits on the plum band (MESITA-6657). */}
      <div className="max-md:bg-[var(--brand-pink-950)] md:order-1">
        <HomeLensBar lens={lens} onSelect={onSelect} />
      </div>
    </div>
  );
}

function familyChips(): { key: string; label: string }[] {
  return [
    { key: EVERY_CHIP, label: EVERY_LABEL },
    ...FILTERABLE_PLACE_FAMILIES.map((f) => ({ key: f.key as string, label: f.label })),
  ];
}

/** The families a row asks the server for: none for All. */
function chipFamilies(chip: string): string[] {
  return chip === EVERY_CHIP ? [] : [chip];
}

/** The places a row shows from the pool, in the server's order. */
function poolPlaces(pool: AreaPool, chip: string): Place[] {
  return chip === EVERY_CHIP ? pool.places : pool.places.filter((p) => (p.area?.familyKeys ?? []).includes(chip));
}

/** The Catalog's page size when the server names none (MESITA-2909). */
const PLACES_PAGE = 20;

/** Pull to reload on a touch screen (MESITA-5351): past PULL_AT px (half
 *  the finger's travel) reloads; the band never grows past PULL_MAX. */
const PULL_AT = 64;
const PULL_MAX = 96;

/** Each row's scroll offset for the page load (MESITA-4454, H3). */
const chipScroll = new Map<string, number>();

const familyKeySet: ReadonlySet<string> = new Set(FILTERABLE_PLACE_FAMILIES.map((f) => f.key as string));

/** A visitor is always anonymous: one pool key. */
const GUEST = "anon";

export function CatalogRails({ initialLens }: { initialLens: Lens }) {
  const t = useT();
  const here = useHomePoint();
  const hereKey = here ? `${here.lat},${here.lng}` : "none";
  const [fetchError, setFetchError] = useState<{ tag: string; message: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const [reloadTag, setReloadTag] = useState<string | null>(null);
  const reloadingRef = useRef<string | null>(null);
  const [pull, setPull] = useState(0);
  const [lens, setLens] = useState<Lens>(initialLens);
  // ?row=<family> opens on that family (MESITA-5176), read once per ask.
  const rowAsk = useSearchParams()?.get("row") ?? null;
  const [chip, setChip] = useState<string>(() => (rowAsk && familyKeySet.has(rowAsk) ? rowAsk : EVERY_CHIP));
  const families = useMemo(() => chipFamilies(chip), [chip]);
  const rankMode = lens === NEAR_CHIP ? "nearby" : "popular";
  const mode = modeKey(rankMode, families);
  const [menuOpen, setMenuOpen] = useState(false);
  const stripRef = useRef<HTMLElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const requestKey = `${GUEST}|${mode}`;
  const errorTag = `${requestKey}|${hereKey}#${retry}`;
  const pool = useSyncExternalStore(
    subscribeModePools,
    () => readModePool(GUEST, mode),
    () => null,
  );

  useEffect(() => {
    // No point while a "Current location" ask is out: no request.
    if (here === null) return;
    const rec = seedFor(mode, here);
    if (modePoolFor(GUEST, mode, rec)) return;
    let cancelled = false;
    const tag = errorTag;
    void (async () => {
      try {
        const next = await apiListAreaPool(browserSupabase(), here, families, {
          rankMode,
          shuffleSeed: rec.seed,
          seedPoint: rec.point,
          seen: seenForRank(mode, rec.seed),
          seenV: 2,
        });
        if (cancelled) return;
        noteHomeSeen(mode, rec.seed, next.order);
        acceptRank(GUEST, mode, rec, next, next.updatedAt);
        setFetchError(null);
        if (reloadingRef.current === requestKey) scrollerRef.current?.scrollTo({ top: 0 });
        reloadingRef.current = null;
        setReloadTag(null);
      } catch (err) {
        if (cancelled) return;
        reloadingRef.current = null;
        setReloadTag(null);
        const ef = err instanceof EFError ? err : null;
        console.warn("[catalog] load failed", {
          code: ef?.code ?? null,
          requestId: ef?.body?.requestId ?? null,
          rankMode,
        });
        setFetchError({ tag, message: errMsg(err, "Couldn't load the catalog") });
      }
    })();
    return () => {
      cancelled = true;
    };
    // `here` is read through hereKey; `families` and `rankMode` through mode.
    // The client is the module's one, made in the browser only (an effect),
    // so a server render never needs the Supabase env.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, hereKey, retry]);
  const failed = fetchError?.tag === errorTag ? fetchError.message : null;

  // RANK ONCE, FILL BY ID (MESITA-3057): one fill at a time per question; a
  // fill that lands for an older question is dropped. A failed fill retries
  // after 1, 2 and 4 s; `fill_invalid` never retries; two empty fills in a
  // row mean the order went stale, so it ranks again.
  const sentinel = useRef<HTMLLIElement | null>(null);
  const filling = useRef<string | null>(null);
  const fails = useRef(0);
  const emptyRun = useRef(0);
  const invalidAt = useRef<string | null>(null);
  const [fillRetry, setFillRetry] = useState(0);
  const liveKey = useRef(requestKey);
  useEffect(() => {
    liveKey.current = requestKey;
    fails.current = 0;
    emptyRun.current = 0;
  }, [requestKey]);
  const shown: Place[] = useMemo(() => (pool ? poolPlaces(pool, chip) : []), [pool, chip]);
  const asked = pool?.asked ?? 0;
  const order = pool?.order;
  const hasMore = order !== undefined && asked < order.length;
  const listing = here !== null && !failed;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !pool || !hasMore || typeof IntersectionObserver === "undefined") return;
    const key = requestKey;
    const start = asked;
    const ids = pool.order.slice(start, pageEnd(start, pool.weaves, pool.pageSize ?? PLACES_PAGE));
    const rankedFrom = pool.rankedFrom;
    const askedOrder = pool.order;
    const adSet = new Set(pool.adIds);
    const adIds = ids.filter((id) => adSet.has(id));
    const fillMode = pool.rankMode ?? rankMode;
    const tag = `${key}@${start}`;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        if (filling.current === tag || invalidAt.current === tag) return;
        filling.current = tag;
        void apiFillAreaPool(browserSupabase(), rankedFrom, families, ids, {
          rankMode: fillMode,
          laneOf: pool.laneOf,
          adIds,
        })
          .then((filled) => {
            if (key !== liveKey.current) return;
            fails.current = 0;
            emptyRun.current = filled.length === 0 ? emptyRun.current + 1 : 0;
            if (emptyRun.current >= 2) {
              emptyRun.current = 0;
              dropModePool(GUEST, mode);
              setRetry((n) => n + 1);
              return;
            }
            updateModePool(GUEST, mode, (cur) =>
              key !== liveKey.current || cur.order !== askedOrder || cur.asked !== start
                ? cur
                : mergeFilledPlaces(cur, filled, start + ids.length),
            );
          })
          .catch((err) => {
            const ef = err instanceof EFError ? err : null;
            const invalid = ef?.code === "fill_invalid";
            (invalid ? console.error : console.warn)("[catalog] fill failed", {
              start,
              size: ids.length,
              code: ef?.code ?? null,
              requestId: ef?.body?.requestId ?? null,
              attempt: fails.current + 1,
            });
            if (invalid) invalidAt.current = tag;
            if (invalid || disposed || key !== liveKey.current) return;
            fails.current += 1;
            if (fails.current <= 3) {
              timer = setTimeout(() => setFillRetry((n) => n + 1), 1000 * 2 ** (fails.current - 1));
            }
          })
          .finally(() => {
            if (filling.current === tag) filling.current = null;
          });
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => {
      disposed = true;
      io.disconnect();
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, order, requestKey, fillRetry, listing]);

  // PULL TO RELOAD ON A TOUCH SCREEN (MESITA-5351): at the top of the list,
  // a finger pulled down past PULL_AT ranks the question again with a new
  // seed. The old cards stay under the spinner until the new ones land.
  const reloading = reloadTag !== null && reloadTag === requestKey;
  const pullable = listing && pool !== null && !reloading;
  const reload = () => {
    if (!pullable) return;
    reseedMode(mode);
    chipScroll.delete(`${lens}|${chip}`);
    reloadingRef.current = requestKey;
    setReloadTag(requestKey);
    setRetry((n) => n + 1);
  };
  const pullRef = useRef({ pullable, reload });
  useEffect(() => {
    pullRef.current = { pullable, reload };
  });
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    let startY: number | null = null;
    let dist = 0;
    const onStart = (e: TouchEvent) => {
      startY = pullRef.current.pullable && el.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null;
      dist = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null) return;
      const dy = e.touches[0].clientY - startY;
      const next = el.scrollTop > 0 || dy <= 0 ? 0 : Math.min(PULL_MAX, dy / 2);
      if (next !== dist) {
        dist = next;
        setPull(next);
      }
    };
    const onEnd = () => {
      if (startY === null) return;
      startY = null;
      if (dist >= PULL_AT) pullRef.current.reload();
      dist = 0;
      setPull(0);
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: true });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  const chips = familyChips();
  const slot = `${lens}|${chip}`;
  const keepScroll = () => {
    if (scrollerRef.current) chipScroll.set(slot, scrollerRef.current.scrollTop);
  };
  const replaceAddress = (nextLens: Lens, nextChip: string) => {
    const path = homeLensPath(nextLens);
    window.history.replaceState(
      null,
      "",
      familyKeySet.has(nextChip) ? `${path}?row=${encodeURIComponent(nextChip)}` : path,
    );
  };
  // A TAP ON THE LIT FAMILY CLEARS IT (MESITA-6681, Pato: "if i click a
  // selected item, that is already selected, deselect it"): back to All.
  const selectFamily = (tapped: string) => {
    const key = chip === tapped ? EVERY_CHIP : tapped;
    if (chip === key) return;
    keepScroll();
    setChip(key);
    replaceAddress(lens, key);
  };
  // A TAP ON THE LIT LENS GOES TO THE TOP (MESITA-5183); the other lens
  // opens at its top, keeping the family.
  const toTop = () => scrollerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  const selectLens = (key: Lens) => {
    if (lens === key) {
      chipScroll.delete(slot);
      toTop();
      return;
    }
    keepScroll();
    chipScroll.delete(`${key}|${chip}`);
    setLens(key);
    replaceAddress(key, chip);
  };
  useLayoutEffect(() => {
    if (!scrollerRef.current) return;
    scrollerRef.current.scrollTop = chipScroll.get(slot) ?? 0;
  }, [slot]);
  // A new point opens the feed at its top.
  const firstPoint = useRef(hereKey);
  useLayoutEffect(() => {
    if (firstPoint.current === hereKey) return;
    firstPoint.current = hereKey;
    chipScroll.clear();
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
  }, [hereKey]);
  // The chosen circle stays in view.
  useEffect(() => {
    // Two rows, one per width (MESITA-6485): scroll the one showing.
    const rows = stripRef.current?.closest("[data-places-strip]")?.querySelectorAll<HTMLElement>("nav[data-family-row]");
    const row = [...(rows ?? [])].find((n) => n.offsetParent !== null);
    const on = row?.querySelector<HTMLElement>("[data-on]");
    if (!row || !on) return;
    const left = on.offsetLeft - 8;
    const right = on.offsetLeft + on.offsetWidth + 8 - row.clientWidth;
    if (left < row.scrollLeft) row.scrollTo({ left, behavior: "smooth" });
    else if (right > row.scrollLeft) row.scrollTo({ left: right, behavior: "smooth" });
  }, [chip]);

  const pill = (c: { key: string; label: string }, inMenu: boolean) => {
    const on = chip === c.key;
    return (
      <button
        key={c.key}
        type="button"
        onClick={() => {
          selectFamily(c.key);
          if (inMenu) setMenuOpen(false);
        }}
        aria-pressed={on}
        data-on={on ? "" : undefined}
        className={cn(CHIP, on ? CHIP_ON : CHIP_OFF)}
      >
        {c.label}
      </button>
    );
  };

  // The phone app's circle (MESITA-6485), below md only.
  const circle = (c: { key: string; label: string }) => {
    const on = chip === c.key;
    return (
      <button
        key={c.key}
        type="button"
        onClick={() => selectFamily(c.key)}
        aria-pressed={on}
        data-on={on ? "" : undefined}
        className={CAT}
      >
        <span aria-hidden className={cn(CAT_EMOJI, on ? CAT_EMOJI_ON : CAT_EMOJI_OFF)}>
          <FamilyMark name={c.key} />
        </span>
        <span className={cn(CAT_NAME, "font-semibold", on ? "text-white" : "text-white/85")}>
          {c.label}
        </span>
      </button>
    );
  };

  // From md the larger circle (MESITA-6611).
  const wideCircle = (c: { key: string; label: string }) => {
    const on = chip === c.key;
    return (
      <button
        key={c.key}
        type="button"
        onClick={() => selectFamily(c.key)}
        aria-pressed={on}
        className={WIDE_CAT}
      >
        <span aria-hidden className={cn(WIDE_CAT_CIRCLE, on ? WIDE_CAT_ON : WIDE_CAT_OFF)}>
          <FamilyMark name={c.key} size={28} />
        </span>
        <span className={cn(WIDE_CAT_NAME, on ? "font-bold text-white" : "font-semibold text-white/85")}>
          {c.label}
        </span>
      </button>
    );
  };

  // THE PHONE'S TOP BAR (MESITA-6485): the wordmark and the city box over
  // the lens boxes; below md only (the wide header is WideHomeHeader).
  const topBar = (
    <div className="md:hidden">
      <HomeTopBar lens={lens} onSelect={selectLens} />
    </div>
  );
  const filtered = chip !== EVERY_CHIP;
  const menuLabel = menuOpen
    ? t("home.families.close")
    : filtered
      ? t("home.families.menuFiltered")
      : t("home.families.menu");
  const menuIcon = menuOpen ? (
    <X className="h-4 w-4" strokeWidth={2.5} aria-hidden />
  ) : (
    <LayoutGrid className="h-4 w-4" strokeWidth={2.25} aria-hidden />
  );
  const strip = (
    <div className="shrink-0 bg-[var(--brand-pink-950)] md:hidden" data-places-strip>
      {/* Below md: the phone app's circles (MESITA-6485). */}
      <div className="flex h-21 items-center md:hidden">
        <div className="flex shrink-0 gap-0.5 pr-0.5 pl-2">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label={menuLabel}
            aria-expanded={menuOpen}
            className={CAT}
            data-places-menu-button
          >
            <span
              aria-hidden
              className={cn(
                CAT_EMOJI,
                menuOpen
                  ? cn(CAT_EMOJI_ON, "text-[#141414]")
                  : filtered
                    ? "border-primary bg-primary text-primary-foreground border"
                    : cn(CAT_EMOJI_OFF, "text-white"),
              )}
            >
              {menuIcon}
            </span>
            <span className={cn(CAT_NAME, "font-semibold text-white/85")}>{t("guest.search.menu")}</span>
          </button>
        </div>
        <nav
          ref={stripRef}
          aria-label={t("home.families.label")}
          className="scrollbar-hide relative flex min-w-0 flex-1 gap-0.5 overflow-x-auto overscroll-x-contain px-1"
          data-family-row
        >
          {chips.map((c) => circle(c))}
        </nav>
      </div>
    </div>
  );
  const menu = (
    <CategoriesModal
      open={menuOpen}
      onClose={() => setMenuOpen(false)}
      layout="chips"
      title={t("home.families.title")}
      closeLabel={t("home.families.close")}
      specials={chips.filter((c) => c.key === EVERY_CHIP).map((c) => pill(c, true))}
    >
      {chips.filter((c) => c.key !== EVERY_CHIP).map((c) => pill(c, true))}
    </CategoriesModal>
  );

  // FROM md HOME'S HEADER SCROLLS WITH THE CARDS (MESITA-6611): the search
  // field and the section pills, then Menu, All and the families.
  const wideHeader = (
    <WideHomeHeader>
      <nav
        aria-label={t("home.families.label")}
        className="mt-5 grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-2"
        data-home-families
      >
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-label={menuLabel}
          aria-expanded={menuOpen}
          className={WIDE_CAT}
          data-places-menu-chip
        >
          <span
            aria-hidden
            className={cn(
              WIDE_CAT_CIRCLE,
              menuOpen ? WIDE_CAT_ON : filtered ? "border-primary bg-primary text-primary-foreground border" : WIDE_CAT_OFF,
              "[&>svg]:h-6 [&>svg]:w-6",
            )}
          >
            {menuIcon}
          </span>
          <span className={cn(WIDE_CAT_NAME, "font-semibold text-white/85")}>{t("guest.search.menu")}</span>
        </button>
        {chips.map((c) => wideCircle(c))}
      </nav>
    </WideHomeHeader>
  );

  const lensLabel = t(lens === NEAR_CHIP ? "home.lens.nearby" : "home.lens.popular");
  const familyLabel = chips.find((c) => c.key === chip)?.label ?? EVERY_LABEL;
  const label = chip === EVERY_CHIP ? lensLabel : `${lensLabel} · ${familyLabel}`;

  let body;
  if (here === null || (pool === null && !failed)) body = <RowFallback />;
  else if (failed)
    body = (
      <EmptyState
        icon={Compass}
        title={t("home.catalog.failedTitle")}
        description={t("home.catalog.failedLine")}
        action={{ label: t("home.catalog.tryAgain"), onClick: () => setRetry((n) => n + 1) }}
      />
    );
  else if (shown.length === 0)
    body =
      chip === EVERY_CHIP ? (
        <EmptyState icon={Compass} title={t("home.catalog.emptyTitle")} description={t("home.catalog.emptyLine")} />
      ) : (
        <EmptyState
          icon={Compass}
          title={t("home.catalog.familyEmptyTitle", { family: familyLabel })}
          description={t("home.catalog.familyEmptyLine")}
        />
      );
  else if (pool) {
    // ONE PLACE IN THE WHOLE ANSWER (MESITA-6480): the card draws wide; the
    // closing pair follows it (MESITA-6610 dropped the grey "that's every
    // place nearby so far" row).
    body = (
      <ul role="list" aria-label={label} className={ROW_LIST}>
        {shown.map((place, i) => (
          <Fragment key={place.id}>
            <PhoneRowCard place={withUserDistance(place, here)} ad={pool.adIds.includes(place.id)} likesBar />
            <PlaceRowCard
              place={withUserDistance(place, here)}
              ad={pool.adIds.includes(place.id)}
              likesBar
            />
            {/* THE YOUR PLACE · REFERRALS PAIR (MESITA-6556): after the 12th
              place, every 24th after it, and closing the finished list
              (MESITA-6610; `home-pairs.ts`). No grey end card. */}
            {pairAfter(i, shown.length, !hasMore) ? <HomeBanner /> : null}
          </Fragment>
        ))}
        {hasMore ? (
          <li
            ref={sentinel}
            className="col-span-full flex h-24 w-full list-none items-center justify-center"
            data-places-more
          >
            <Spinner label={t("home.catalog.loadingMore")} />
          </li>
        ) : null}
      </ul>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-home>
      {topBar}
      {strip}
      <div className="relative flex min-h-0 flex-1">
        {menu}
        <div
          ref={scrollerRef}
          className={cn(
            ROW_SCROLLER,
            "bg-card scrollbar-thin-dark isolate flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-none",
          )}
          data-home-scroller
        >
          {pull > 0 || reloading ? (
            <div
              className="flex shrink-0 items-center justify-center overflow-hidden"
              style={{ height: reloading ? PULL_AT : pull }}
              data-places-reload
            >
              {reloading ? (
                <Spinner label={t("home.catalog.loadingNew")} />
              ) : (
                <div aria-hidden style={{ opacity: Math.min(1, pull / PULL_AT), transform: `rotate(${pull * 4}deg)` }}>
                  <Spinner className="animate-none" />
                </div>
              )}
            </div>
          ) : null}
          {wideHeader}
          {body}
        </div>
      </div>
    </div>
  );
}
