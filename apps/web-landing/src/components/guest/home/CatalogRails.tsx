"use client";

// HOME ON THE WEB (MESITA-6436), imported from the old guest web's
// CatalogRails (MESITA-2517 … MESITA-5436) and cut to what a visitor can do.
// Checked against the phone (apps/mobile discovery: lens-bar, family-strip,
// location-context), which wins where they differ.
//
// THE WEB'S OWN LAYOUT (MESITA-6480, Pato 2026-12-09): one top bar, text
// family chips and photo-on-top cards in a full-width grid.
//
//   [Nearby|Popular|Social] [⌖ Distrito Tec ⌄]
//   [▦] (All) (Restaurants) (Coffee) (Bar) …      the family inside the lens
//   ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐
//   │photo │ │photo │ │photo │ │photo │          as many 260px+ columns as
//   │facts │ │facts │ │facts │ │facts │          the centre holds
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
  roundAt,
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
import { LocationPicker } from "./LocationPicker";
import { PlaceRowCard } from "./PlaceRowCard";
import { PhoneRowCard } from "./PhoneRowCard";
import { FamilyMark } from "@/lib/family-icons";
import { Wordmark } from "../BrandHeader";
import { ROW_LIST, ROW_SCROLLER } from "./place-grid-classes";
import { Spinner } from "./Spinner";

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
// inside, the name at 10px under it; the chosen circle is ink.
const CAT =
  "flex min-w-14 shrink-0 flex-col items-center gap-0.5 pb-1 type-meta transition active:scale-[0.96] outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg";
const CAT_EMOJI = "flex h-11 w-11 items-center justify-center rounded-full text-lg leading-none transition";
const CAT_EMOJI_OFF = "bg-card border-border border";
const CAT_EMOJI_ON = "bg-foreground border border-transparent";
const CAT_NAME = "relative w-full truncate text-center";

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
// bold, with a hairline shadow, the others semibold grey.
const SEGMENT =
  "focus-visible:ring-primary flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[18px] border px-2 text-sm font-semibold transition outline-none focus-visible:ring-2 active:scale-[0.97] md:flex-none md:gap-0 md:rounded-[10px] md:border-0 md:px-4 lg:h-[34px]";
const SEGMENT_ON =
  "bg-foreground text-card border-foreground md:bg-card md:text-foreground md:shadow-sm lg:bg-white lg:font-bold lg:text-[#171717] lg:shadow-[0_1px_2px_rgba(0,0,0,.08)]";
const SEGMENT_OFF =
  "bg-card border-border text-muted-foreground md:bg-transparent md:font-medium md:hover:text-foreground lg:font-semibold lg:text-[#5d5d5d]";

/** Nearby · Popular · Social. Nearby and Popular swap in place (`onSelect`)
 *  on the places screen; every other segment is a link to its lens's
 *  address. */
export function HomeLensBar({ lens, onSelect }: { lens: HomeLens; onSelect?: (key: Lens) => void }) {
  const t = useT();
  return (
    <nav
      aria-label={t("home.lens.label")}
      className="flex w-full gap-1 px-2 pb-2 md:w-auto md:rounded-[14px] md:bg-muted md:p-1 lg:rounded-[13px] lg:bg-soft"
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

/** HOME'S TOP BAR (MESITA-6480, MESITA-6485). Below md the phone app's
 *  header (the wordmark, the location box at the right) over its lens bar;
 *  from md one band: the lens switch, then the location. From lg the Round 4
 *  board (MESITA-6573): the lenses at the left, the city box pushed to the
 *  right, 24px over and 32px in from the sides; the 18px under it is the
 *  next band's. SocialHome draws this bar too, so the inset lives here. */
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
      <div className="md:order-1">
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

/** Whether row `i` closes a batch round (MESITA-5429). */
function closesBatch(pool: AreaPool, list: readonly Place[], i: number, hasMore: boolean): boolean {
  if (i + 1 === list.length) return !hasMore || Boolean(pool.weaves);
  if (!pool.weaves) return (i + 1) % (pool.pageSize ?? PLACES_PAGE) === 0;
  const here = roundAt(pool.order.indexOf(list[i].id), pool.weaves);
  const next = roundAt(pool.order.indexOf(list[i + 1].id), pool.weaves);
  return here !== null && next !== null && here !== next;
}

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
  const selectFamily = (key: string) => {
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
        <span className={cn(CAT_NAME, "font-semibold", on ? "text-foreground" : "text-muted-foreground")}>
          {c.label}
        </span>
      </button>
    );
  };

  // THE TOP BAR (MESITA-6480): the lens switch and the location, one band.
  const topBar = <HomeTopBar lens={lens} onSelect={selectLens} />;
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
    <div className="bg-card border-border shrink-0 border-b lg:border-b-0" data-places-strip>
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
                  ? cn(CAT_EMOJI_ON, "text-card")
                  : filtered
                    ? "border-primary bg-primary text-primary-foreground border"
                    : cn(CAT_EMOJI_OFF, "text-foreground"),
              )}
            >
              {menuIcon}
            </span>
            <span className={cn(CAT_NAME, "text-muted-foreground font-semibold")}>{t("guest.search.menu")}</span>
          </button>
        </div>
        <nav
          aria-label={t("home.families.label")}
          className="scrollbar-hide relative flex min-w-0 flex-1 gap-0.5 overflow-x-auto overscroll-x-contain px-1"
          data-family-row
        >
          {chips.map((c) => circle(c))}
        </nav>
      </div>
      {/* From md: text chips (MESITA-6480), the Menu chip first with its
        grid mark and word, as the phone's circle says (MESITA-6573). From
        lg 18px under the top bar, 32px in, no rule under the row. */}
      <div className="hidden items-center gap-2 pt-1 pb-3 pl-4 md:flex lg:pt-[18px] lg:pb-0 lg:pl-8">
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-label={menuLabel}
          aria-expanded={menuOpen}
          className={cn(
            CHIP,
            "gap-1.5 px-3",
            menuOpen ? CHIP_ON : filtered ? "border-primary bg-primary text-primary-foreground" : CHIP_OFF,
          )}
          data-places-menu-chip
        >
          {menuIcon}
          {t("guest.search.menu")}
        </button>
        <nav
          ref={stripRef}
          aria-label={t("home.families.label")}
          className="scrollbar-thin-dark relative flex min-w-0 flex-1 gap-2 overflow-x-auto overscroll-x-contain pr-4 pb-1 lg:pr-8"
          data-family-row
        >
          {chips.map((c) => pill(c, false))}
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
    // ONE PLACE IN THE WHOLE ANSWER (MESITA-6480): the card draws wide, and
    // on Nearby a row under it says that is all so far and offers Popular.
    const onlyOne = shown.length === 1 && !hasMore;
    body = (
      <ul role="list" aria-label={label} className={ROW_LIST}>
        {shown.map((place, i) => (
          <Fragment key={place.id}>
            <PhoneRowCard place={withUserDistance(place, here)} ad={pool.adIds.includes(place.id)} likesBar />
            <PlaceRowCard
              place={withUserDistance(place, here)}
              ad={pool.adIds.includes(place.id)}
              likesBar
              wide={onlyOne}
            />
            {onlyOne && lens === NEAR_CHIP ? (
              <li
                className="bg-fill col-span-full flex list-none flex-wrap items-center gap-4 rounded-2xl p-5"
                data-home-only-one
              >
                <span className="flex min-w-0 flex-[1_1_16rem] flex-col gap-0.5">
                  <span className="text-base font-semibold">{t("home.catalog.onlyOneTitle")}</span>
                  <span className="text-muted-foreground text-sm">{t("home.catalog.onlyOneLine")}</span>
                </span>
                <button
                  type="button"
                  onClick={() => selectLens(ALL_CHIP)}
                  className="bg-card border-border text-foreground hover:bg-muted focus-visible:ring-primary h-11 rounded-xl border px-4 text-sm font-semibold transition outline-none focus-visible:ring-2"
                >
                  {t("home.catalog.seePopular")}
                </button>
              </li>
            ) : null}
            {/* ONE BANNER CLOSES EACH BATCH (MESITA-5257, MESITA-5283, MESITA-6556). */}
            {closesBatch(pool, shown, i, hasMore) ? <HomeBanner /> : null}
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
          {body}
        </div>
      </div>
    </div>
  );
}
