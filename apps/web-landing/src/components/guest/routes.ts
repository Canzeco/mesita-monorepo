// THE GUEST WEB'S ROUTE MAP (MESITA-6435): the only place a guest-web address
// is written, trimmed to the rows a visitor without an account can open: the
// web is browse-only (MESITA-6431), so there are no member rows.
// The menu and Back read it.
//
// THE WORDS. tab: one of the menu's. page: pushed over the screen it was
// opened from; it has Back. panel: a place, a modal over the map from md and
// full screen on a phone. An address says what the thing is; `parent` says
// where Back lands.
//
//   label        tab / row   address
//   Guide        discover    /discover (the map; `/` sends here, /search and
//                            /home/* are 308s to it)
//                discoverCity /discover/<city>, and in Spanish
//                discoverCityEs /es/discover/<city> (MESITA-8167)
//   Add a Place  add         /add (find a place and pay to add it)
//   Products     products    /products (the five products, MESITA-8156)
//   About        mesita      /mesita (what Mesita is, MESITA-8123)
//
// A place keeps its own permanent address, /place/<slug>: the phone's Share
// sends it and the app links claim it. It lights Discover.

/** The menu's tabs, in order. */
export type GuestTab = "discover" | "add" | "products" | "mesita";

/** How a screen arrives: a menu `tab`, a pushed `page`, or a `panel`. */
type RouteKind = "tab" | "page" | "panel";

type RouteRow<P extends string = string> = {
  /** Segments; `:name` takes any one segment. */
  pattern: P;
  tab: GuestTab;
  kind: RouteKind;
  /** The row Back lands on when nothing of ours is under this screen. */
  parent: string | null;
  /** Is there room at the phone screen's foot for the bar of a place being
   *  added (add/PlaceWait)? A place owns the whole screen. */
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
  products: row("/products", "products", "tab", null),
  mesita: row("/mesita", "mesita", "tab", null),
  // One thesis (MESITA-8114), opened from the Mesita page.
  thesis: row("/investors/:id", "mesita", "page", "mesita"),
  discover: row("/discover", "discover", "tab", null),
  discoverCity: row("/discover/:city", "discover", "tab", null),
  discoverCityEs: row("/es/discover/:city", "discover", "tab", null),
  // A place owns the whole phone screen (Back is the way out); on a desktop
  // it opens in the right column.
  place: row("/place/:id", "discover", "panel", "discover", false),
  placeContact: row("/place/:id/contact", "discover", "page", "place", false),
  // One stored menu file; menuId is its index in products.menu.
  placeMenu: row("/place/:id/menu/:menuId", "discover", "page", "place", false),
  // Add (MESITA-6706): one big field that opens Add a place.
  add: row("/add", "add", "tab", null),
} as const satisfies Record<string, RouteRow>;

/** Investors is a section of About Mesita, and a link at the foot of
 *  Products and About (MESITA-8156). */
export const INVESTORS_HREF = "/mesita#investors";

/** GETTING THE APP: a redirect, not a screen (app/consumer-app/route.ts), so
 *  link it with a plain <a>. The QR codes encode it. */
export const GET_APP_HREF = "/consumer-app";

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

/** May the bar of a place being added show on a phone here? */
export function barShowsOn(pathname: string): boolean {
  const id = routeFor(pathname);
  return id ? ROUTE_MAP[id].bar : true;
}
