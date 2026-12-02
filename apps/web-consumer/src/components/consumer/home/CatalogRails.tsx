"use client";

import dynamic from "next/dynamic";
import { FamilyMark } from "@/lib/family-icons";

// Home — two tabs under Home's header (Pato, MESITA-2517: "header (Mesita
// location as it is) then another header (Places. Social) … If places, show
// the horizontal catalog, is social, show the social feed. easy peasy").
//
//   Mesita            [⌖ Tecnologico ⌄]   Home's header (ModeTabs): the
//   ─────────────────────────────────────  location alone (MESITA-2405),
//        Places       │      Social         written to lib/active-location.ts
//   ━━━━━━━━━━━━━━━━━                       and read here.
//   ┌──┬────────────────────────────┐
//   │❤️│ ┌───────┬─────────────┐    │
//   │⭐│ │ photo │ name · facts │    │  one row per place
//   │☕│ └───────┴─────────────┘    │
//
// PLACES IS ONE VIEW (Pato, MESITA-3789: "remove places 1.0 and remake
// places 3.0 to just places"): the emoji rail at the left edge (MESITA-3781,
// tappable since MESITA-3785) beside rows of photo · facts (PlaceRowCard,
// MESITA-3662). Saved, the guest's hearts, sits above Top (MESITA-3718,
// MESITA-3763). Places 1.0, the family column beside big tiles (MESITA-2519
// … MESITA-3690), is deleted, and with it the Places 1.0 · 3.0 split of
// MESITA-3762. Social: the activity feed (SocialFeed), full width.
//
// All (the default: every place) is ranked the Map's way (Pato, MESITA-2516:
// "only keeping All is cleaner. just like in map"), Proximity ×
// Popularity × Premier's tier (MESITA-2925), and so is every family chip. All is the
// server's ONE ranked Area pool (MESITA-2379/2384):
// Google and Mesita places merged, scored and ranked there; this screen
// pages it (20 tiles at a time, more on scroll). A family chip ASKS ITS OWN
// QUESTION (MESITA-2438): it sends the family's key, so Google gets that
// family's full type list and the server lists its primary places before
// its secondary ones. Each question's list is kept for the page load
// (lib/catalog-modes.ts), so going back to a row spends nothing. Above
// each tile, TEMPORARILY, the Search map's score tag: the sources that found
// it, proximity · popularity · final (MESITA-2708). `useUserLocation` asks
// for location on mount. No search bar.
// The request sends no predicates, so a saved scope can never keep cutting
// this list.
//
// THREE QUESTIONS, THREE LISTS (MESITA-4454, Discovery ranking v2): Nearby
// (chip `near`), Popular (chip `all`) and each family chip send their own
// `rankMode` and keep their own ranked answer for the page load
// (lib/catalog-modes.ts; a reload draws a new feed, MESITA-4463): a seed per mode, held until the guest moves 300 m,
// so going back to a mode shows the same order, instantly, at the scroll it
// was left at. A row wears "Ad" only when the rank put it in an ad slot.
//
// TWO BARS (Pato, 2026-11-29, MESITA-5176: "i want an extra bar in this
// menu" — Nearby | Popular | Social over Menu · All · F1 · F2):
//
//   [ Nearby ] [ Popular ] [ Social ]     the feed (the lens)
//   [▦] (All) (☕) (🍺) (🍳) …             the family inside it
//
// The question is now lens × family: Nearby or Popular, every family (All)
// or one. A family chip no longer asks the Family feed: it narrows the
// lens's own feed (Nearby Organic + Nearby Premier, or Popular Organic +
// Popular Premier, discovery-feeds.ts), so each pair is its own list.

import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Compass, Heart, LayoutGrid, Store, Users, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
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
  seenForRank,
  readModePool,
  reseedMode,
  seedFor,
  subscribeModePools,
  updateModePool,
} from "@/lib/catalog-modes";
import { FILTERABLE_PLACE_FAMILIES } from "@/lib/place-families";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { useServerProfile, useViewer } from "@/lib/identity-context";
import { trackEvent } from "@/lib/analytics/track";
import { useUserLocation } from "@/lib/use-user-location";
import { withUserDistance } from "@/lib/place-distance";
import { useCreatedPlaces, withCreatedPlaces } from "@/lib/created-places";
import { useOpenGooglePlace } from "@/lib/use-open-google-place";
import { useCardSaveShare } from "@/lib/use-card-save-share";
import { readSavedPlacePreviews, useSavedPlaces } from "@/lib/saved-places";
import { enrichPlaceOverview } from "@/lib/adapters/enrich-overview";
import { CONSUMER_ROUTES } from "@/lib/consumer-route-contract";
import { EmptyState, Spinner } from "@/components/shared";
import { CategoriesModal } from "./CategoriesModal";
import { RemoveSavedDialog } from "@/components/consumer/RemoveSavedDialog";
import { RowFallback } from "./DiscoverFallback";
import { ROW_LIST } from "./place-grid-classes";
import { PlaceRowCard } from "./PlaceRowCard";
import { HomeAddPlaceRow } from "./HomeAddPlaceRow";
import { useLiveReservations } from "@/lib/use-live-reservations";
import { useActiveLocation } from "@/lib/active-location";
import { cn, errMsg } from "@/lib/utils";

// Social is the second tab, and a big one: it loads when that tab first
// opens, not with Places (MESITA-3014). The row skeleton stands in.
const SocialFeed = dynamic(
  () => import("./SocialFeed").then((m) => m.SocialFeed),
  {
    loading: () => <RowFallback />,
  },
);

// NO BLUE BAR (Pato, 2026-11-15, MESITA-4037: "remove blue from selected
// family is not required anymore"): the white band alone marks a chosen
// family. SAVED'S BAR IS RED, the heart's colour (Pato, MESITA-3718: "for saved
// instead of blue selector use red. its the only exception").
// ONE ROW, CLOSED OR OPEN (Pato, MESITA-3800: "it must be vertically
// aligned the closed menu with the open menu"): the rail and the open menu
// draw every family in the same 44px row, the emoji centred in the same 48px
// column, so opening only grows the width. DARK, REALLY DARK (Pato,
// MESITA-3812: "make the sidebar menu dark, really dark"): the ink token
// (bg-foreground, never a raw colour), names in text-card, the chosen row a
// lighter ink band (bg-card/15) with the blue bar (red for Saved) in both.
// THE CHOSEN ROW IS WHITE (Pato, MESITA-4015: "selected menu item must be
// white, not dark. white with blue / red stuff at the left"): a solid card
// band with ink text, the 4px blue bar (red for Saved) at its left; the
// blue bar left with MESITA-4037, Saved keeps its red one.
// LIGHT AGAIN (Pato, 2026-11-17, MESITA-4268: "lets try making the later
// bar instead of dark, light"): the grey fill token with ink names, no
// edge line (MESITA-4270 took MESITA-4268's hairline away).
// Reverses MESITA-3812/3813's almost-ink surface.
// A HORIZONTAL STRIP, NO SIDE RAIL (Pato, 2026-11-18, MESITA-4410: "i
// don't want a lateral menu. i want a menu and horizontal menu below
// places"): under the Places · Social strip, one scrolling row of pills,
// emoji and name; the chosen pill is ink, the rest grey (the app's chip
// pair). A menu button at its left opens every family at once. The emoji
// rail and its widening menu (MESITA-3781…MESITA-4294) are gone.
// UBER EATS' CATEGORY ROW (Pato, 2026-11-18, MESITA-4410: "it must look
// the horizontal menu like the horizontal menu of uber eats listing pizza
// and all that shit as categories"): a big emoji over its name, no box, no
// pill; the chosen one's name is bold ink over a short ink bar, the rest
// regular grey. Every tile is the same 64px column, so the row reads as a
// shelf of icons.
// SMALLER, ON GREY, NAMED (Pato, 2026-11-18, MESITA-4415: "add a carousel
// in a gray background, make icons smaller, and actually mention what is
// about. very small letters for the family text. icon is enough"): the row
// sat on a grey band under a small label (both gone, MESITA-4416/4418); 24px emoji in 52px
// columns, the names at the floor size (type-meta, 10px). A LITTLE BIGGER
// (Pato, 2026-11-19, MESITA-4452: "a bit bigger, just a bitttt"): 44px
// circles, 56px columns; the names stay 10px. THE EMOJI SMALLER (MESITA-4464:
// "carrousel emojis are just toooo big"): 18px in the 44px circle.
const CAT =
  "flex min-w-14 shrink-0 flex-col items-center gap-0.5 pb-1 type-meta transition active:scale-[0.96]";
// WHITE, BETWEEN TWO LINES, IN CIRCLES (Pato, 2026-11-18, MESITA-4416:
// "border / families carousel (white background, fams in white circles,
// selected circle black background) / border"): each emoji in a 40px white
// circle with a hairline ring; the chosen circle is ink. The line above is
// the Places · Social strip's own hairline, so the band draws only the one
// below (two lines would stack into 2px).
const CAT_EMOJI =
  "flex h-11 w-11 items-center justify-center rounded-full text-lg leading-none transition";
// SQUARES FOR THE SPECIALS, CIRCLES FOR THE FAMILIES (Pato, MESITA-4428:
// "i don't like the current separations at all. the lines look like shit.
// maybe try square boxes for the special boxes and circular boxes for the
// family boxes"): Menu, Saved, Near and Top are rounded squares; the ticks
// between them (MESITA-4427) are gone. The shape is the separation.
// ONLY MENU IS SQUARE (Pato, MESITA-4570: "make all circles except for the
// menu"): Saved, Nearby and Popular are circles like the families again.
// A CIRCLE TOO (Pato, 2026-11-29, MESITA-5220: "make menu rounded not
// squared"): the Menu tile is round like the families.
const CAT_SQUARE = "rounded-full";
const CAT_EMOJI_OFF = "bg-card border-border border";
// A FAINT TINT TELLS THEM APART (Pato, 2026-11-18, MESITA-4421: "special
// families slightly purple background, normal families slightly blue, but
// really lightly"): Saved and Top a whisper of purple, every family a
// whisper of blue; Menu stays white; the chosen circle stays ink.
// STRONGER, AND RED (Pato, MESITA-4423: "those backgrounds are too light
// and look like shit. and not purple. red"): the specials a light red,
// the families a light blue, each with a ring of its own hue.
// NO TINTS (Pato, MESITA-4427: "I don't like the colors red and blue at
// all, maybe try adding another lines … menu LINE saved near top LINE
// families"): every circle white with a hairline ring again; short ticks
// split Menu, the specials and the families instead (MESITA-4421/4423's
// purple, red and blue tints are gone).
const CAT_TINT_SPECIAL = CAT_EMOJI_OFF;
const CAT_TINT_FAMILY = CAT_EMOJI_OFF;
const CAT_EMOJI_ON = "bg-foreground border border-transparent";
const CAT_NAME = "relative w-full truncate text-center";

/** Saved and All: not families, so the Categories modal lists them first,
 *  apart (MESITA-4417). Nearby, Popular and Social moved to the top bar
 *  (MESITA-5176). */
function isSpecial(key: string): boolean {
  return key === SAVED_CHIP || key === EVERY_CHIP;
}

/** The column's default row: every place, one list, ranked like the Search
 *  map (Pato, MESITA-2516: "only keeping All is cleaner. just like in map").
 *  It replaced Nearby and Popular (MESITA-2426), which were one pool in two
 *  orders. */
export const ALL_CHIP = "all";
/** What the guest reads for `all` (MESITA-2534): Popular since MESITA-4454
 *  (Names, Pato). The key stays `all`: a rename resets stored choices. */
export const TOP_LABEL = "Popular";

/** The guest's hearted places (MESITA-3718): read from the local saved
 *  store, never the pool. */
export const SAVED_CHIP = "saved";
export const SAVED_LABEL = "Saved";

/** NEAR (Pato, 2026-11-18, MESITA-4423): every family. Its own question
 *  since MESITA-4454 (`rankMode: "nearby"`), read as Nearby; the key stays
 *  `near`. It shared Top's pool and order before. */
export const NEAR_CHIP = "near";
export const NEAR_LABEL = "Nearby";

/** SOCIAL IS A CHIP (Pato, 2026-11-23, MESITA-4758: "remove the places/social
 *  banner on top … add social as an extra special category: Menu Saved Social
 *  Nearby Popular"): the feed keeps its own address, /home/social, so person
 *  cards, sign intents and redirects still land on it. */
export const SOCIAL_CHIP = "social";
export const SOCIAL_LABEL = "Social";

/** ALL, THE FAMILIES ROW'S FIRST CIRCLE (Pato, 2026-11-29, MESITA-5176:
 *  "Menu · All · F1 · F2"): every family, under whichever lens is on. */
export const EVERY_CHIP = "every";
export const EVERY_LABEL = "All";

/** The top bar (MESITA-5176): the feed, then Social. Keys are the old chip
 *  keys (`near`, `all`, `social`): ?row= links and stored choices keep
 *  working. */
export const LENSES = [
  { key: NEAR_CHIP, label: NEAR_LABEL },
  { key: ALL_CHIP, label: TOP_LABEL },
  { key: SOCIAL_CHIP, label: SOCIAL_LABEL },
] as const;
export type Lens = typeof NEAR_CHIP | typeof ALL_CHIP;

/** All (and the old Top and Near keys) are every family; any other row is
 *  one family. */
export function isEveryFamily(chip: string): boolean {
  return chip === EVERY_CHIP || chip === ALL_CHIP || chip === NEAR_CHIP;
}

/** Home's tabs, each its own address (Pato, MESITA-2597). PLACES IS
 *  ONE VIEW (Pato, MESITA-3789: "remove places 1.0 and remake places 3.0 to
 *  just places"): the emoji rail beside rows of photo · facts, at
 *  /home/nearby and /home/popular, one address per lens (MESITA-5436).
 *  Places 1.0's family column and big tiles are gone; /home/rows and
 *  /home/places are legacy addresses. */
// AN ICON BESIDE EACH WORD (Pato, 2026-11-18, MESITA-4346: "maybe in
// Places and [Social] add an icon"): a storefront for the places, people
// for Social, in the word's own colour.
export const HOME_TABS = [
  { key: "places", label: "Places", href: CONSUMER_ROUTES.home, Icon: Store },
  {
    key: "social",
    label: "Social",
    href: CONSUMER_ROUTES.homeSocial,
    Icon: Users,
  },
] as const;
export type HomeTab = (typeof HOME_TABS)[number]["key"];

/** The tab a Home address shows: Social at its own address, Places
 *  anywhere else under Home. */
export function homeTabOf(pathname: string): HomeTab {
  return pathname === CONSUMER_ROUTES.homeSocial ? "social" : "places";
}

/** THE LENS IS THE ADDRESS (Pato, 2026-12-02, MESITA-5436: "directly load
 *  home/nearby or home/popular"): Popular at /home/popular, Nearby at
 *  /home/nearby, none elsewhere (Social keeps the last one). */
export function homeLensOf(pathname: string): Lens | null {
  if (pathname === CONSUMER_ROUTES.homePopular) return ALL_CHIP;
  if (pathname === CONSUMER_ROUTES.home) return NEAR_CHIP;
  return null;
}

/** A lens's own address. */
export function homeLensPath(lens: Lens): string {
  return lens === ALL_CHIP
    ? CONSUMER_ROUTES.homePopular
    : CONSUMER_ROUTES.home;
}

/** The Places tab's left column, top to bottom (MESITA-2519): Saved, the
 *  guest's hearts (MESITA-3718), then Top in one scrolling list (MESITA-2534),
 *  then every guest family. Google Places and Mesita Places are not guest choices
 *  (MESITA-2381): they are the sources All mixes. A family with nothing here
 *  says so rather than hiding. */
export function placesChips(): { key: string; label: string; emoji: string }[] {
  return [
    // A HEART, AND THE WORD IS SAVED, never Favorites (Pato, MESITA-3718).
    { key: SAVED_CHIP, label: SAVED_LABEL, emoji: "❤️" },
    // All leads the families row (MESITA-5176); Social, Nearby and Popular
    // are the top bar now.
    { key: EVERY_CHIP, label: EVERY_LABEL, emoji: "🍴" },
    ...FILTERABLE_PLACE_FAMILIES.map((f) => ({
      key: f.key as string,
      label: f.label,
      emoji: f.emoji,
    })),
  ];
}

/** The Catalog's page size when the server names none (MESITA-2909). Pages
 *  come from the server now (MESITA-3044): the next one appends on scroll. */
export const PLACES_PAGE = 20;

/** Whether row `i` closes a batch round (MESITA-5429): the next row sits in
 *  a later round, or it is the last row loaded. An older EF with no rounds:
 *  every `pageSize` rows, and the last row once nothing is left. */
function closesBatch(pool: AreaPool, list: readonly Place[], i: number, hasMore: boolean): boolean {
  if (i + 1 === list.length) return !hasMore || Boolean(pool.weaves);
  if (!pool.weaves) return (i + 1) % (pool.pageSize ?? PLACES_PAGE) === 0;
  const here = roundAt(pool.order.indexOf(list[i].id), pool.weaves);
  const next = roundAt(pool.order.indexOf(list[i + 1].id), pool.weaves);
  return here !== null && next !== null && here !== next;
}

/** Pull to reload (MESITA-5351): a pull past PULL_AT px (half the finger's
 *  travel) reloads; the band never grows past PULL_MAX. A wheel gesture
 *  started at the top reloads after WHEEL_AT px of upward scroll. */
const PULL_AT = 64;
const PULL_MAX = 96;
const WHEEL_AT = 240;

/** The families a row asks the server for (MESITA-2438): its own key, or
 *  none for All (every family). */
export function chipFamilies(chip: string): string[] {
  return isEveryFamily(chip) ? [] : [chip];
}

/** The places a row shows from the pool, in the server's order. A family
 *  row's pool is already that family's (MESITA-2438); the filter stays as a
 *  guard when area.familyKeys and family_keys disagree. */
export function poolPlaces(pool: AreaPool, chip: string): Place[] {
  return isEveryFamily(chip)
    ? pool.places
    : pool.places.filter((p) => (p.area?.familyKeys ?? []).includes(chip));
}

/** Saved places, newest save first, from their stored previews. */
export function savedPlaceList(
  savedIds: ReadonlySet<string>,
  previews: ReadonlyMap<string, Place>,
): Place[] {
  return [...savedIds]
    .reverse()
    .map((id) => previews.get(id))
    .filter((p): p is Place => p != null)
    .map((p) => enrichPlaceOverview(p));
}

/* NO LOCATION, NO FEED (Pato, 2026-11-21, MESITA-4542: "make location
 * selector mandatory. don't say, if you don't have any location, go to
 * popular. NO."). With no point every ranking chip (Nearby, Popular, each
 * family) sends no request and waits on the skeleton, under the app's
 * location gate (MESITA-4589, Pato: "YOU CANNOT USE MESITA IF YOU DON'T
 * SELECT A LOCATION"); the catalog EF refuses a rank with no point too. Saved and Social never gate. This reverses
 * MESITA-2472 ("no location is not a dead end": Popular ranked with
 * Proximity abstaining) and MESITA-4454's "See Popular". */

/** Each row's scroll offset, for the tab session (MESITA-4454, H3); keyed
 *  by lens and family since MESITA-5176. */
const chipScroll = new Map<string, number>();

/** The family keys a ?row= link may ask for (MESITA-5176). */
const familyKeySet: ReadonlySet<string> = new Set(
  FILTERABLE_PLACE_FAMILIES.map((f) => f.key as string),
);

export function CatalogRails() {
  const supabase = useBrowserSupabase();
  const viewer = useViewer();
  // The guest's live tables, by place: a row with one wears the red badge
  // on its photo (MESITA-4453).
  const tables = useLiveReservations();
  const coords = useUserLocation();
  const openGooglePlace = useOpenGooglePlace();
  // A failed rank, for the question it failed on: another question (or Try
  // again) hides it.
  const [fetchError, setFetchError] = useState<{
    tag: string;
    message: string;
  } | null>(null);
  // Try again re-runs the fetch for the same request key (MESITA-2921): the
  // old link pointed at the page already open, so nothing refetched.
  const [retry, setRetry] = useState(0);
  // PULL TO RELOAD (MESITA-5351): the question being reloaded, so a reload
  // left behind by a tap on another lens or family never spins over it.
  const [reloadTag, setReloadTag] = useState<string | null>(null);
  const reloadingRef = useRef<string | null>(null);
  // How far the guest has pulled past the top, in px (0 = not pulling).
  const [pull, setPull] = useState(0);
  // null = the guest's current location; a saved location = search from it.
  const origin = useActiveLocation();
  // NO RADIUS (MESITA-2909): the Catalog ranks every Mesita place from
  // this point; a saved pin's radius no longer cuts anything. No point at
  // all: no rank, the chooser instead (MESITA-4542).
  const here = origin ?? coords ?? null;
  const hereKey = here ? `${here.lat},${here.lng}` : "none";
  // The tab is the address (MESITA-2597); this component lives in Home's
  // layout, so the chip, the pool and the scroll survive a tab switch.
  const pathname = usePathname() ?? CONSUMER_ROUTES.home;
  const tab = homeTabOf(pathname);
  const router = useRouter();
  // The top bar's feed (MESITA-5176) is the address (MESITA-5436), so the
  // first paint already shows the rolled lens. Social shows none: the last
  // lens stays, for the rows a family tapped there opens. With no location
  // Nearby asks for it.
  const pathLens = homeLensOf(pathname);
  const [lastLens, setLastLens] = useState<Lens>(pathLens ?? NEAR_CHIP);
  if (pathLens && pathLens !== lastLens) setLastLens(pathLens);
  const lens: Lens = pathLens ?? lastLens;
  // The families row's choice: All, Saved or one family.
  const [chip, setChip] = useState<string>(EVERY_CHIP);
  // The last row that reads a pool (MESITA-2438): Saved and the Social tab
  // read none, so they keep it and never spend a request.
  const [poolChip, setPoolChip] = useState<string>(EVERY_CHIP);
  // ?row=saved OPENS ON SAVED (MESITA-4327): Me's Saved box is a shortcut
  // to this row, not a page of its own. Read during render (React's
  // prop-to-state pattern), once per ask, so a tap on another row after
  // it still wins.
  const rowAsk = useSearchParams()?.get("row") ?? null;
  const [lastRowAsk, setLastRowAsk] = useState<string | null>(null);
  if (rowAsk !== lastRowAsk) {
    setLastRowAsk(rowAsk);
    if (rowAsk === SAVED_CHIP) setChip(SAVED_CHIP);
    // A family tapped from Social, or kept across a lens switch, keeps the
    // lens (MESITA-5176, MESITA-5436).
    if (rowAsk && familyKeySet.has(rowAsk)) {
      setChip(rowAsk);
      setPoolChip(rowAsk);
    }
  }
  const families = useMemo(() => chipFamilies(poolChip), [poolChip]);
  // The question (MESITA-4454, MESITA-5176): the lens's feed, every family
  // or one.
  const rankMode = lens === NEAR_CHIP ? "nearby" : "popular";
  const mode = modeKey(rankMode, families);
  // NO POINT, NO FEED (MESITA-4542): every ranking chip shows the chooser;
  // Saved never gates (it ranks nothing).
  const noPoint = here === null && chip !== SAVED_CHIP;
  // The menu: every family at once, dropped over the rows (MESITA-4410).
  const [menuOpen, setMenuOpen] = useState(false);
  // THE BAND NEVER HIDES (Pato, 2026-11-18, MESITA-4429: "Places and
  // social are fixed, never move nor hide, and the families are fixed too"):
  // MESITA-4428's fold-on-scroll is gone.
  const stripRef = useRef<HTMLElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  // THE POOL IS THIS GUEST'S (autoplan eng E1, MESITA-4207): its offers are
  // narrowed per guest, so a pool kept across a sign-out or sign-in would
  // show another guest's chips; the guest is part of the key.
  const guest = useServerProfile()?.id ?? "anon";
  const requestKey = `${guest}|${mode}`;
  const errorTag = `${requestKey}|${hereKey}#${retry}`;
  // The mode's kept answer, painted the moment its chip is tapped (H3).
  const pool = useSyncExternalStore(
    subscribeModePools,
    () => readModePool(guest, mode),
    () => null,
  );

  useEffect(() => {
    // NO POINT, NO REQUEST (MESITA-4542), whatever the chip: the effect
    // ranks `poolChip`, which stays on the last ranked chip while Saved
    // shows, and the EF refuses a rank with no point.
    if (here === null) return;
    // The mode's seed from here: the same while the guest stays within
    // 300 m of where it was made (C2, M-a).
    const rec = seedFor(mode, here);
    // A pool ranked with this seed and point paints from the store: no request.
    if (modePoolFor(guest, mode, rec)) return;
    let cancelled = false;
    const tag = errorTag;
    void (async () => {
      try {
        const next = await apiListAreaPool(supabase, here, families, {
          rankMode,
          shuffleSeed: rec.seed,
          seedPoint: rec.point,
          seen: seenForRank(mode, rec.seed),
          seenV: 2,
        });
        if (cancelled) return;
        noteHomeSeen(mode, rec.seed, next.order);
        // A new config drops every mode's list and seed (DX-b).
        acceptRank(guest, mode, rec, next, next.updatedAt);
        setFetchError(null);
        // A reload's new feed opens at its top (MESITA-5351).
        if (reloadingRef.current === requestKey)
          scrollerRef.current?.scrollTo({ top: 0 });
        reloadingRef.current = null;
        setReloadTag(null);
      } catch (err) {
        if (cancelled) return;
        reloadingRef.current = null;
        setReloadTag(null);
        // The EF's code and requestId join this failure to its
        // `catalog_page_error` log line (MESITA-2921).
        const ef = err instanceof EFError ? err : null;
        console.warn("[catalog] load failed", {
          code: ef?.code ?? null,
          requestId: ef?.body?.requestId ?? null,
          rankMode,
        });
        setFetchError({
          tag,
          message: errMsg(err, "Couldn't load the catalog"),
        });
      }
    })();
    return () => {
      cancelled = true;
    };
    // `here` is read through hereKey; `families` and `rankMode` through mode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, guest, mode, hereKey, retry]);
  const failed = fetchError?.tag === errorTag ? fetchError.message : null;

  // A GOOGLE CARD THE GUEST OPENED, SAVED OR SHARED IS A MESITA CARD once
  // the create lands (Pato, MESITA-2683: "the profile has been created but i
  // still have the old not created profile data in the carousel"): its tile
  // swaps in place, photo and profile link, in this pool and in any kept
  // one, wherever the create happened. It replaced a reload of the whole
  // pool on the create (MESITA-2307), which missed a Home that was not on
  // screen and paid a Google call for one card.
  const createdPlaces = useCreatedPlaces();
  const { savedIds, hydrated: savedHydrated } = useSavedPlaces();

  // RANK ONCE, FILL BY ID (MESITA-3057, Pato: "don't bring the data of all
  // 1000 places in one run … have all the ids … then populate with data and
  // the images"): the pool holds every ranked id (`order`) and the cards
  // filled so far; the sentinel under the last tile asks for the next
  // `pageSize` ids' cards, scored from the point the order was ranked at,
  // until `asked` reaches the end, with the rank's mode and the ad-slot ids
  // among them (MESITA-4454, M-c). One fill at a time per question; a fill
  // that lands for an older question, or after `asked` moved, is dropped, so
  // no slice is skipped. A failed fill retries after 1 s, 2 s and 4 s, then
  // the next time the sentinel scrolls into view; `fill_invalid` never
  // retries. Two empty fills in a row mean the order went stale: rank again.
  const sentinel = useRef<HTMLLIElement | null>(null);
  const filling = useRef<string | null>(null);
  const fails = useRef(0);
  const emptyRun = useRef(0);
  const invalidAt = useRef<string | null>(null);
  const [fillRetry, setFillRetry] = useState(0);
  // The question on screen now: a fill that lands for an older one is dropped.
  const liveKey = useRef(requestKey);
  useEffect(() => {
    liveKey.current = requestKey;
    fails.current = 0;
    emptyRun.current = 0;
  }, [requestKey]);
  const shown: Place[] = useMemo(
    () =>
      pool ? withCreatedPlaces(poolPlaces(pool, poolChip), createdPlaces) : [],
    [pool, poolChip, createdPlaces],
  );
  const asked = pool?.asked ?? 0;
  const order = pool?.order;
  const hasMore = order !== undefined && asked < order.length;
  // The ranked list is on screen. Social, Saved and an error unmount the
  // sentinel, so the observer rebinds when the list comes back.
  const listing =
    tab === "places" && chip !== SAVED_CHIP && !noPoint && !failed;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !pool || !hasMore || typeof IntersectionObserver === "undefined")
      return;
    const key = requestKey;
    const start = asked;
    // The next batch round (MESITA-5429): each lane's Batch size, every page.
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
        void apiFillAreaPool(supabase, rankedFrom, families, ids, {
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
              dropModePool(guest, mode);
              setRetry((n) => n + 1);
              return;
            }
            updateModePool(guest, mode, (cur) =>
              key !== liveKey.current ||
              cur.order !== askedOrder ||
              cur.asked !== start
                ? cur
                : mergeFilledPlaces(cur, filled, start + ids.length),
            );
          })
          .catch((err) => {
            // The EF's code and requestId join this to its log line.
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
              timer = setTimeout(
                () => setFillRetry((n) => n + 1),
                1000 * 2 ** (fails.current - 1),
              );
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

  // PULL TO RELOAD (Pato, 2026-11-30, MESITA-5351: "if I am exploring places
  // and I scroll to the top, reload feed"): at the top of a ranked list, a
  // finger pulled down past PULL_AT, or a wheel scrolled up past the top on a
  // computer, ranks the question again with a new seed (a new feed, unseen
  // places first, MESITA-5170). The old cards stay under the spinner until
  // the new ones land; then the list opens at its top.
  const reloading = reloadTag !== null && reloadTag === requestKey;
  const pullable = listing && pool !== null && !reloading;
  const reload = () => {
    if (!pullable) return;
    reseedMode(mode);
    // The new feed opens at its top, now and when its row comes back.
    chipScroll.delete(`${lens}|${chip}`);
    reloadingRef.current = requestKey;
    setReloadTag(requestKey);
    setRetry((n) => n + 1);
  };
  // The listeners are bound once; they read the latest through this ref.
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
      startY =
        pullRef.current.pullable && el.scrollTop <= 0 && e.touches.length === 1
          ? e.touches[0].clientY
          : null;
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
    // A wheel gesture that STARTS at the top and keeps going up reloads; a
    // fling that only arrives at the top (its momentum, < 250 ms apart) never
    // does.
    let armed = false;
    let acc = 0;
    let last = -Infinity;
    const onWheel = (e: WheelEvent) => {
      if (e.timeStamp - last > 250) {
        armed = el.scrollTop <= 0 && e.deltaY < 0;
        acc = 0;
      }
      last = e.timeStamp;
      if (!armed || !pullRef.current.pullable) return;
      if (e.deltaY > 0) {
        armed = false;
        return;
      }
      acc -= e.deltaY;
      if (acc >= WHEEL_AT) {
        armed = false;
        pullRef.current.reload();
      }
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: true });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    el.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
      el.removeEventListener("wheel", onWheel);
    };
  }, []);

  /** What the events say about a tile: its source, rank and final score. */
  const tileFacts = (place: Place, rank: number) => ({
    source: place.area?.source ?? (place.googleOnly ? "google" : "mesita"),
    rank,
    final: place.area?.final ?? null,
  });

  // SAVE AND SHARE ON A TILE (MESITA-2663, MESITA-2668): the shared card
  // hook, which creates a Google-only place first. A save is a
  // `home_card_save` with the tile's facts.
  // One Places view since MESITA-3789; the events keep a mode field.
  const cardMode = "places";
  const cards = useCardSaveShare((place, rank) =>
    trackEvent(supabase, "home_card_save", {
      mode: cardMode,
      place_id: place.id,
      ...tileFacts(place, rank),
    }),
  );

  // ONE TAB BAND under Home's header (Pato, MESITA-2517: "another header
  // (Places. Social) … If places, show the horizontal catalog, is social,
  // show the social feed"): two equal tabs, the chosen one bold over a BLACK
  // BAR THE TAB'S FULL WIDTH on the strip's bottom edge (Pato, MESITA-2539:
  // "maybe make the line full now. black on the bottom. as it was"; MESITA-
  // 2530/2533 had underlined the word, MESITA-2527 first drew this bar). It replaced the left category column (MESITA-2367).
  // The strip is WHITE like the header, one light top block over the tiles,
  // its hairline the only line; the word's underline marks the tab (Pato,
  // MESITA-2537: "making the header white and the second header also light.
  // and the lateral bark darker"; MESITA-2530/2531 had a grey of its own).
  // No "new" dot on Social (MESITA-4044, Pato: "of course there are always
  // new events"): MESITA-2536's dot and its one-minute poll are gone.

  // NO SAVED FOR ANONYMOUS (Pato, 2026-11-17, MESITA-4288: "anonymous users
  // cannot save places. don't show that option"): the rail starts at Top.
  const chips = placesChips().filter(
    (c) => viewer !== "anonymous" || c.key !== SAVED_CHIP,
  );
  // A row's scroll slot: the lens and the family (MESITA-5176); Saved is
  // one slot whatever the lens.
  const slot = chip === SAVED_CHIP ? SAVED_CHIP : `${lens}|${chip}`;
  const keepScroll = () => {
    if (scrollerRef.current)
      chipScroll.set(slot, scrollerRef.current.scrollTop);
  };
  const selectFamily = (key: string) => {
    if (tab === "social") {
      // Back to the rows with this one asked (MESITA-4758).
      router.replace(
        `${homeLensPath(lens)}?row=${encodeURIComponent(key)}`,
        { scroll: false },
      );
    }
    if (chip === key && tab !== "social") return;
    const c = chips.find((x) => x.key === key);
    if (c) trackEvent(supabase, "home_mode_view", { mode: c.label });
    // EACH ROW KEEPS ITS PLACE (MESITA-4454, H3): the offset it was left at
    // comes back with it.
    keepScroll();
    setChip(key);
    // Saved reads no pool: the last pool chip stays asked.
    if (key !== SAVED_CHIP) setPoolChip(key);
  };
  // THE TOP BAR (MESITA-5176): Nearby or Popular keeps the family; Social
  // is its own address, as the Social chip was (MESITA-4758).
  // A TAP GOES TO THE TOP (Pato, 2026-11-29, MESITA-5183: "if i am in nearby
  // and i click nearby, scroll to the top. its a quick button to scroll"):
  // the lit segment scrolls its list up; another segment opens at its top,
  // not at the offset it was left at. Families still keep their place.
  const toTop = () =>
    scrollerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  const selectLens = (key: string) => {
    if (key === SOCIAL_CHIP) {
      if (tab !== "social") {
        trackEvent(supabase, "home_mode_view", { mode: SOCIAL_LABEL });
        router.replace(CONSUMER_ROUTES.homeSocial, { scroll: false });
      } else toTop();
      return;
    }
    if (key !== NEAR_CHIP && key !== ALL_CHIP) return;
    if (lens === key && tab !== "social") {
      chipScroll.delete(slot);
      toTop();
      return;
    }
    trackEvent(supabase, "home_mode_view", {
      mode: key === NEAR_CHIP ? NEAR_LABEL : TOP_LABEL,
    });
    if (tab !== "social") keepScroll();
    // From Social, the rows open on every family (MESITA-4808); Saved is
    // not a feed, so a lens tapped over it shows that feed's rows.
    const next =
      tab === "social"
        ? EVERY_CHIP
        : chip === SAVED_CHIP
          ? poolChip
          : chip;
    // The segment's list opens at its top.
    chipScroll.delete(`${key}|${next}`);
    setChip(next);
    setPoolChip(next);
    // THE LENS IS THE ADDRESS (MESITA-5436): the family rides along.
    const path = homeLensPath(key);
    router.replace(
      familyKeySet.has(next)
        ? `${path}?row=${encodeURIComponent(next)}`
        : path,
      { scroll: false },
    );
  };
  // A row's offset returns with it; a row seen for the first time starts
  // at the top. Only the DOM is touched, never state.
  useLayoutEffect(() => {
    if (tab !== "places" || !scrollerRef.current) return;
    scrollerRef.current.scrollTop = chipScroll.get(slot) ?? 0;
  }, [slot, tab]);
  // THE LANDING (MESITA-4542): a location chosen under the app's location
  // gate (MESITA-4589) opens the feed at the top; the chip's stored offset
  // is from before it.
  const hadPoint = useRef(here !== null);
  useLayoutEffect(() => {
    const had = hadPoint.current;
    hadPoint.current = here !== null;
    if (had || here === null) return;
    chipScroll.delete(slot);
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
    // Fires on the null → point transition only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hereKey]);
  const pill = (
    c: { key: string; label: string; emoji: string },
    inMenu: boolean,
  ) => {
    // On Social no family is lit: the top bar's Social is (MESITA-5176).
    const on = tab !== "social" && chip === c.key;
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
        className={cn(CAT, inMenu && "min-w-0")}
      >
        <span
          aria-hidden
          className={cn(
            CAT_EMOJI,
            // Every pill is a circle, Social too (Pato, MESITA-4803: "only
            // menu square"), strip and modal; the Menu tile is CAT_SQUARE.
            on
              ? CAT_EMOJI_ON
              : isSpecial(c.key)
                ? CAT_TINT_SPECIAL
                : CAT_TINT_FAMILY,
          )}
        >
          {/* FLUENT FLAT, NOT THE PHONE'S EMOJI (Pato, 2026-11-23,
              MESITA-4782: "colors encode information"; chose "A · Fluent
              Flat"): each chip wears its family's picture from our files.
              Social stays a happy face (MESITA-4768). */}
          {/* ALL'S STORE IN COLOUR (Pato, 2026-11-29, MESITA-5184: "its not
              harmonic with the other categories"): the store he picked
              (MESITA-5183) as a flat picture like every family's,
              families/every.svg. A line icon before it. */}
          <FamilyMark name={c.key} on={on} />
        </span>
        <span
          className={cn(
            CAT_NAME,
            on
              ? "text-foreground font-semibold"
              : "text-muted-foreground font-semibold",
          )}
        >
          {c.label}
        </span>
      </button>
    );
  };
  // The chosen pill stays in view: a pick from the menu, or ?row=saved,
  // scrolls the strip to it.
  useEffect(() => {
    // Only when it is out of view, and only the row itself scrolls: on a
    // first load Top is already in view, so the row opens at its start with
    // Menu showing (MESITA-4413; centring it hid Menu and half of Top).
    const row = stripRef.current;
    const on = row?.querySelector<HTMLElement>("[data-on]");
    if (!row || !on) return;
    const left = on.offsetLeft - 8;
    const right = on.offsetLeft + on.offsetWidth + 8 - row.clientWidth;
    if (left < row.scrollLeft) row.scrollTo({ left, behavior: "smooth" });
    else if (right > row.scrollLeft)
      row.scrollTo({ left: right, behavior: "smooth" });
  }, [chip, tab]);
  // THE TOP BAR (Pato, 2026-11-29, MESITA-5176): three equal segments over
  // the families row; the chosen one ink, the rest the app's grey chip.
  const lensOn = tab === "social" ? SOCIAL_CHIP : lens;
  const lensBar = (
    <nav
      aria-label="Feeds"
      // 1 : 1 : 1.5 (Pato, 2026-11-29, MESITA-5216: "make both header and
      // sections same height, and then categories 1.5"): this band is the
      // header's 56px, its boxes the location box's 40; the families 84.
      className="bg-card border-border flex h-14 shrink-0 items-center gap-2 border-b px-2"
      data-home-lenses
    >
      {LENSES.map((l) => {
        const on = lensOn === l.key;
        return (
          <button
            key={l.key}
            type="button"
            onClick={() => selectLens(l.key)}
            aria-pressed={on}
            className={cn(
              "flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-semibold transition active:scale-[0.98]",
              // WHITE, LIKE THE CATEGORY CIRCLES (Pato, 2026-11-29, MESITA-5177:
              // "must have white background same as the categories boxes"):
              // card fill and the hairline ring; the chosen one ink. MENU'S
              // ROUNDED BOX, NOT A PILL ("menu must also be a rounded box
              // here", MESITA-5177).
              on
                ? cn(CAT_EMOJI_ON, "text-card")
                : cn(CAT_EMOJI_OFF, "text-muted-foreground"),
            )}
          >
            {/* AN ICON BEFORE EACH WORD (Pato, 2026-11-29, MESITA-5177: "add
                icons to nearby and popular and social too"): the pin, the
                star and the face the chips wore (MESITA-4782). */}
            <FamilyMark name={l.key} size={18} className="shrink-0" />
            <span className="truncate">{l.label}</span>
          </button>
        );
      })}
    </nav>
  );
  const strip = (
    // NO LABEL (Pato, MESITA-4418: "don't mention categories it looks super
    // dirty"): MESITA-4415's "Categories" eyebrow is gone; the circles say it.
    // WHITE AGAIN (Pato, MESITA-4439: "make background white again of the
    // carousel"): MESITA-4436's grey band is undone.
    <div
      className="bg-card border-border flex h-21 shrink-0 items-center border-b"
      data-places-strip
    >
      {/* THE MENU STAYS PUT (Pato, MESITA-4423: "menu must be fixed"): its
          tile sits outside the scroller, pinned at the left, so it is always one tap away while the categories slide
          under nothing. It was the row's first tile (MESITA-4410). */}
      <div className="flex shrink-0 gap-0.5 pr-0.5 pl-2">
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-label={
            menuOpen
              ? "Close families"
              : isSpecial(chip) || tab === "social"
                ? "All families"
                : "All families, a family is chosen"
          }
          aria-expanded={menuOpen}
          className={CAT}
          data-places-menu-button
        >
          <span
            aria-hidden
            className={cn(
              CAT_EMOJI,
              CAT_SQUARE,
              // Red while a family is chosen (not All or Saved), as Search's
              // Menu (Pato, 2026-11-24, MESITA-4847; a red dot, MESITA-4685).
              menuOpen
                ? cn(CAT_EMOJI_ON, "text-card")
                : isSpecial(chip) || tab === "social"
                  ? cn(CAT_EMOJI_OFF, "text-foreground")
                  : "border-destructive bg-destructive text-destructive-foreground border",
            )}
          >
            {menuOpen ? (
              <X className="h-4 w-4" strokeWidth={2.5} />
            ) : (
              <LayoutGrid className="h-4 w-4" strokeWidth={2.25} />
            )}
          </span>
          <span className={cn(CAT_NAME, "text-muted-foreground font-semibold")}>
            Menu
          </span>
        </button>
      </div>
      <nav
        ref={stripRef}
        aria-label="Families"
        className="scrollbar-hide relative flex min-w-0 flex-1 gap-0.5 overflow-x-auto overscroll-x-contain px-1"
      >
        {/* All leads, right of Menu (MESITA-5176; Social did, MESITA-4803,
            before it moved to the top bar). SAVED IS NOT IN THE ROW (Pato,
            2026-11-29, MESITA-5161: "not direct access in home"): it lives
            in the Menu window and on Me. */}
        {chips.filter((c) => c.key !== SAVED_CHIP).map((c) => pill(c, false))}
      </nav>
    </div>
  );
  // THE MENU (MESITA-4417): every family as the row's own tiles, four to a
  // line, in a modal over the whole card (CategoriesModal).
  const menu = (
    <CategoriesModal
      open={menuOpen}
      onClose={() => setMenuOpen(false)}
      // Saved alone, between two lines (MESITA-5131); an anonymous visitor
      // has no Saved, so no group and no line.
      saved={
        chips.some((c) => c.key === SAVED_CHIP)
          ? chips.filter((c) => c.key === SAVED_CHIP).map((c) => pill(c, true))
          : undefined
      }
      specials={chips
        .filter((c) => c.key === EVERY_CHIP)
        .map((c) => pill(c, true))}
    >
      {chips.filter((c) => !isSpecial(c.key)).map((c) => pill(c, true))}
    </CategoriesModal>
  );

  // Home's header (the location alone, MESITA-2405) → the tabs → on Places
  // the family strip over full-width rows (MESITA-4410), on Social the feed;
  // the pane scrolls on its own.
  const shell = (inner: ReactNode) => (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Removing from Saved asks first (MESITA-4676). */}
      <RemoveSavedDialog
        name={cards.pendingRemove?.name ?? null}
        onConfirm={cards.confirmRemove}
        onCancel={cards.cancelRemove}
      />
      {/* NO LOCATION, NO FAMILIES (Pato, 2026-11-21, MESITA-4589: "if no
          location, don't even show the families carousel"). */}
      {/* The top bar always: Social needs no location (MESITA-5176). */}
      {lensBar}
      {/* THE FAMILIES ARE PINNED UNDER THE TOP BAR, ONE HEADER (Pato,
          2026-11-30, MESITA-5351: "the menu of categories is not scrollable,
          it is a box below sections … there must not be an empty space
          between categories and sections. Only between categories and
          places"): the row sits above the scroller, so only the cards move
          and a pull opens its gap under the families. MESITA-5182 had made
          it the scroller's first child, scrolling away. */}
      {/* NO FAMILIES ON SOCIAL (Pato, 2026-11-29, MESITA-5177: "in social
          remove the categories"): the feed has none to pick. */}
      {here !== null && tab !== "social" ? strip : null}
      <div className="relative flex min-h-0 flex-1">
        {here !== null ? menu : null}
        {/* ISOLATE: the rows' own z-10 (the offer and Save · Share over the
            card's stretched link, MESITA-3797) stays inside this pane.
            NO BOUNCE (MESITA-5351): the pull band below is the only thing
            that moves past the top. */}
        <div
          ref={scrollerRef}
          className="bg-card scrollbar-thin-dark isolate flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-none"
          data-home-scroller
        >
          {/* ONE SPINNER, TOP AND BOTTOM (Pato, 2026-11-30, MESITA-5351:
              "use a spinning bar, both if I reload the feed scrolling to the
              top, or when I am loading the next batch scrolling to the
              bottom"): the app's ring, turning with the finger while it
              pulls, spinning while the new feed loads. */}
          {tab !== "social" && (pull > 0 || reloading) ? (
            <div
              className="flex shrink-0 items-center justify-center overflow-hidden"
              style={{ height: reloading ? PULL_AT : pull }}
              data-places-reload
            >
              {reloading ? (
                <Spinner label="Loading new places" />
              ) : (
                <div
                  aria-hidden
                  style={{
                    opacity: Math.min(1, pull / PULL_AT),
                    transform: `rotate(${pull * 4}deg)`,
                  }}
                >
                  <Spinner className="animate-none" />
                </div>
              )}
            </div>
          ) : null}
          {inner}
        </div>
      </div>
    </div>
  );

  // The score overlay follows Discovery's switch (MESITA-4757), read off the
  // last rank answer; Saved rows follow the same answer. No answer yet, or
  // one from an older EF: shown, as before the switch.
  const showScores = pool?.showScores !== false;

  // PLACES' ROWS (MESITA-3662, Places since MESITA-3789): the ranked
  // places, one row each, drawn as PlaceRowCard.
  // A row is an ad only in an ad slot (MESITA-4454, H4): its id is in the
  // rank's `adIds`. Saved rows (no rank) never are.
  const rows = (
    list: readonly Place[],
    label: string,
    paged: boolean,
    ranked: AreaPool | null = null,
  ) => (
    <div>
      <ul role="list" aria-label={label} className={ROW_LIST}>
        {list.map((place, i) => (
          <Fragment key={place.id}>
            <PlaceRowCard
              place={withUserDistance(place, coords)}
              ad={ranked ? ranked.adIds.includes(place.id) : false}
              rank={
                ranked
                  ? { pre: ranked.preShuffle[place.id] ?? null, shown: i + 1 }
                  : null
              }
              showScores={showScores}
              likesBar={ranked !== null}
              saved={cards.isSaved(place)}
              table={tables.get(place.id) ?? null}
              onToggle={() => cards.toggle(place, i + 1)}
              onShare={() => cards.share(place)}
              onOpen={() =>
                trackEvent(supabase, "home_card_open", {
                  mode: cardMode,
                  place_id: place.id,
                  ...tileFacts(place, i + 1),
                })
              }
              onOpenGoogle={() => openGooglePlace(place)}
            />
            {/* ADD A PLACE CLOSES EACH BATCH (Pato, 2026-11-30, MESITA-5257,
              MESITA-5283: "batch, mesita ad, load next batch"): after every
              page of ranked places, before the next page loads, and after the
              last row once nothing is left to load. */}
            {ranked && closesBatch(ranked, list, i, hasMore) ? (
              <HomeAddPlaceRow at={here} />
            ) : null}
          </Fragment>
        ))}
        {/* THE NEXT BATCH SPINS (Pato, 2026-11-30, MESITA-5351: "use a
            spinning bar … when I am loading the next batch scrolling to the
            bottom"): while places are left, the list ends in the room
            MESITA-5289 left for it, half a place card tall, with the app's
            ring in the middle; the next batch lands there. */}
        {paged && hasMore ? (
          <li
            ref={sentinel}
            className="flex aspect-[4/1] w-full list-none items-center justify-center"
            data-places-more
          >
            <Spinner label="Loading more places" />
          </li>
        ) : null}
      </ul>
    </div>
  );
  const waiting = <RowFallback />;
  const tiles = rows;

  // Social reads its own feed, never the catalog (MESITA-2474, MESITA-2517).
  if (tab === "social") return shell(<SocialFeed />);

  // SAVED (MESITA-3718): the hearts, newest first, as Home's own tiles; local,
  // so no error and no paging. Unsaving here drops the tile (with Undo).
  if (chip === SAVED_CHIP) {
    if (!savedHydrated) return shell(waiting);
    const saved = savedPlaceList(savedIds, readSavedPlacePreviews<Place>());
    return shell(
      saved.length === 0 ? (
        <EmptyState
          icon={Heart}
          title="Nothing saved yet"
          description="Tap the heart on a place and it lands here."
        />
      ) : (
        tiles(saved, SAVED_LABEL, false)
      ),
    );
  }

  // THE ORDER IS THE RULE (MESITA-4542): Social returned above, then Saved,
  // and only now the point. No point: the tile skeleton, under the app's
  // location gate (MESITA-4589), which asks for one over every screen.
  if (noPoint) return shell(waiting);

  if (failed) {
    return shell(
      <EmptyState
        icon={Compass}
        title="Couldn't load the catalog"
        description="Tonight's places didn't come back. Try again in a moment."
        action={{ label: "Try again", onClick: () => setRetry((n) => n + 1) }}
      />,
    );
  }

  if (pool === null) return shell(waiting);

  const lensLabel = lens === NEAR_CHIP ? NEAR_LABEL : TOP_LABEL;
  const label =
    chip === EVERY_CHIP
      ? lensLabel
      : `${lensLabel} · ${chips.find((c) => c.key === chip)?.label ?? "Places"}`;
  const familyLabel = chips.find((c) => c.key === chip)?.label ?? "Places";
  // The Catalog has no radius (MESITA-2909): an empty pool is an empty
  // catalog (or every place under the floor), wherever the point is.
  const empty = isEveryFamily(chip) ? (
    <EmptyState
      icon={Compass}
      title="No places yet"
      description="Check back soon."
    />
  ) : (
    <EmptyState
      icon={Compass}
      title={`Nothing in ${familyLabel} here yet`}
      description="Try another family, or another location."
    />
  );

  return shell(shown.length === 0 ? empty : tiles(shown, label, true, pool));
}
