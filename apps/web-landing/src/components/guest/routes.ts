// THE GUEST WEB'S ROUTE MAP (MESITA-6435): the only place a guest-web address
// is written, trimmed to the rows a visitor without an account can open: the
// web is browse-only (MESITA-6431), so there are no member or partners rows.
// The menu, the bottom bar and Back all read it.
//
// THE WORDS. tab: one of the menu's five. page: pushed over the screen it was
// opened from; it has Back. panel: a place, a modal over the map from md and
// full screen on a phone. An address says what the thing is; `parent` says
// where Back lands.
//
//   label        tab / row   address
//   Discover     discover    /discover (the map; `/` sends here, /search and
//                            /home/* are 308s to it)
//   Add          add         /add (Add a place)
//   Referrals    referrals   /referrals (what a code earns; the app makes it)
//   Consumer App consumerApp /consumer-app (the phone app; the web never signs in)
//   Business Portal businessPortal /business-portal (Mesita Business)
//
// A place keeps its own permanent address, /place/<slug>: the phone's Share
// sends it and the app links claim it. It lights Discover.

/** The menu's tabs, in order. */
export type GuestTab = "discover" | "add" | "referrals" | "consumerApp" | "businessPortal";

/** How a screen arrives: a menu `tab`, a pushed `page`, or a `panel`. */
type RouteKind = "tab" | "page" | "panel";

type RouteRow<P extends string = string> = {
  /** Segments; `:name` takes any one segment. */
  pattern: P;
  tab: GuestTab;
  kind: RouteKind;
  /** The row Back lands on when nothing of ours is under this screen. */
  parent: string | null;
  /** Does the phone's bottom bar show? */
  bar: boolean;
};

const row = <P extends string>(
  pattern: P,
  tab: GuestTab,
  kind: RouteKind,
  parent: string | null,
  bar = true,
): RouteRow<P> => ({ pattern, tab, kind, parent, bar });

const ROUTE_MAP = {
  discover: row("/discover", "discover", "tab", null),
  // A place owns the whole phone screen (Back is the way out); on a desktop
  // it opens in the right column.
  place: row("/place/:id", "discover", "panel", "discover", false),
  placeContact: row("/place/:id/contact", "discover", "page", "place", false),
  // One stored menu file; menuId is its index in products.menu.
  placeMenu: row("/place/:id/menu/:menuId", "discover", "page", "place", false),
  // Add (MESITA-6706): one big field that opens Add a place.
  add: row("/add", "add", "tab", null),
  // Referrals (MESITA-7099): a page of its own; Add's pill links here.
  referrals: row("/referrals", "referrals", "tab", null),
  // The Consumer App page: the phone app (the web never signs anyone in).
  consumerApp: row("/consumer-app", "consumerApp", "tab", null),
  // The Business Portal page, Mesita Business (MESITA-6886).
  businessPortal: row("/business-portal", "businessPortal", "tab", null),
} as const satisfies Record<string, RouteRow>;

type RouteId = keyof typeof ROUTE_MAP;

/** The address of a row with no params (a tab). */
export function routeHref(id: RouteId): string {
  return ROUTE_MAP[id].pattern;
}

const COMPILED = (Object.keys(ROUTE_MAP) as RouteId[]).map((id) => {
  const segs = ROUTE_MAP[id].pattern.split("/").filter(Boolean);
  return { id, segs, fixed: segs.filter((x) => !x.startsWith(":")).length };
});

/** The screen a pathname shows, or null (an unknown address). A fixed
 *  segment beats a `:param`. */
function routeFor(pathname: string): RouteId | null {
  const parts = pathname.split(/[?#]/)[0]!.split("/").filter(Boolean);
  let best: { id: RouteId; fixed: number } | null = null;
  for (const c of COMPILED) {
    if (c.segs.length !== parts.length) continue;
    if (!c.segs.every((x, i) => x.startsWith(":") || x === parts[i])) continue;
    if (!best || c.fixed > best.fixed) best = { id: c.id, fixed: c.fixed };
  }
  return best?.id ?? null;
}

/** The tab a pathname lights: its row's, or, for an address with no row,
 *  its first segment's tab. */
export function tabFor(pathname: string): GuestTab | null {
  const id = routeFor(pathname);
  if (id) return ROUTE_MAP[id].tab;
  const first = pathname.split("/").filter(Boolean)[0];
  if (!first) return null;
  for (const c of COMPILED) {
    if (c.segs[0] === first) return ROUTE_MAP[c.id].tab;
  }
  return null;
}

/** Does the phone's bottom bar show on this pathname? */
export function barShowsOn(pathname: string): boolean {
  const id = routeFor(pathname);
  return id ? ROUTE_MAP[id].bar : true;
}

/** `pathname` is `root` itself or under it (`/place` matches `/place/1`,
 *  never `/places`). A trailing slash on `root` is ignored. */
export function isAtRoute(pathname: string, root: string): boolean {
  const r = root.endsWith("/") ? root.slice(0, -1) : root;
  return pathname === r || pathname.startsWith(`${r}/`);
}
