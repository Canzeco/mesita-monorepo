import { isAppPath } from "./routes";

const WEB_HOSTS = ["mesita.ai", "www.mesita.ai"];
const GATES = ["update", "suspended", "onboarding", "open"] as const;
/** The web pages that sell something digital, past the ones readLink turns
 *  into a native screen: Stripe's return from Add a place, and any page under
 *  Upgrade, Add a place or Plan. None ever reaches the in-app browser. */
const WEB_PURCHASE = [/^\/place\/[^/]+\/(upgrade|reserve)\//, /^\/search\/(add|generate)\//, /^\/me\/plan\//];

export type Link =
  /** `remember`: where to return after sign-in, when it is not `path`. */
  | { kind: "path"; path: string; remember?: string }
  /** A development or preview link that forces a gate, to screenshot it. */
  | { kind: "gate"; gate: (typeof GATES)[number] }
  /** Not for the app. */
  | { kind: "ignore" };

/** A path segment as the URL parser left it (percent-encoded), decoded once
 *  and encoded once, so an id lands in its new path or query exactly once. */
function segment(raw: string): string {
  let value = raw;
  try {
    value = decodeURIComponent(raw);
  } catch {
    // A malformed escape: kept as it came, then encoded.
  }
  return encodeURIComponent(value);
}

/** Where an incoming address goes. A link never acts. A mesita.ai page this
 *  build has no screen for opens in an in-app browser, so a link the web could
 *  serve never dead-ends, unless the page sells something digital: that never
 *  opens. Old web addresses are rewritten here and only here. */
export function readLink(address: string, allowForcedGate: boolean): Link {
  let url: URL;
  try {
    url = new URL(address.startsWith("/") ? `https://mesita.ai${address}` : address);
  } catch {
    return { kind: "path", path: "/" };
  }
  const web = url.protocol === "https:" || url.protocol === "http:";
  if (web && !WEB_HOSTS.includes(url.hostname)) return { kind: "ignore" };
  // The dev client's own link carries the bundler's address.
  if (!web && url.hostname === "expo-development-client") return { kind: "path", path: "/" };
  // mesita://place/1 and mesita:///place/1 are the same address.
  const bare = `/${[web ? "" : url.hostname, ...url.pathname.split("/")].filter(Boolean).join("/")}`;
  // Stripe's return from a bank check (@/lib/stripe): Stripe reads it.
  if (bare.startsWith("/stripe-redirect") || bare.startsWith("/safepay")) return { kind: "ignore" };
  // Google's return to the browser sheet (MESITA-5405); the sheet reads it.
  if (bare.startsWith("/auth/callback")) return { kind: "ignore" };
  if (bare.startsWith("/gate/")) {
    const gate = GATES.find((g) => bare === `/gate/${g}`);
    return allowForcedGate && gate ? { kind: "gate", gate } : { kind: "path", path: "/" };
  }
  if (bare === "/home") return { kind: "path", path: `/${url.search}` };
  // The web's old /sign?next=<path> keeps its return address: next is read
  // as a link of its own (old addresses rewritten, no gate), and auth keeps
  // it only if it is a path of this app (rememberTarget).
  if (bare === "/sign") {
    const next = url.searchParams.get("next");
    const back = next?.startsWith("/") && !next.startsWith("//") ? readLink(next, false) : null;
    return back?.kind === "path" ? { kind: "path", path: "/sign-in", remember: back.path } : { kind: "path", path: "/sign-in" };
  }
  // A friend's gift link (MESITA-5387): the web's /wallet/gift/<token> and
  // its short /g/<token> (next.config's redirect to it) both open the native
  // claim screen, never the in-app browser.
  const gift = bare.match(/^\/wallet\/gift\/([^/]+)$/) ?? bare.match(/^\/g\/([^/]+)$/);
  if (gift) return { kind: "path", path: `/pay/gift/${segment(gift[1])}${url.search}` };
  // The web's Me › Gift is the card picker (MESITA-5428); mobile's /me/gift
  // is one gift's ticket, opened with an id.
  if (bare === "/me/gift" && !url.searchParams.has("id")) return { kind: "path", path: "/wallet/send" };
  // A Google-only place, by its Google id (MESITA-5400): Search already
  // generates one from a tap on a googleOnly result (GenerateSheet), so the
  // address hands it the id and Search opens the same sheet on mount.
  const placeGoogle = bare.match(/^\/place\/google\/([^/]+)$/);
  if (placeGoogle) return { kind: "path", path: `/search?gid=${segment(placeGoogle[1])}` };
  // The web's singular reservation detail (MESITA-5400): mobile's own
  // address is the plural list's /reservations/<id>.
  const reservationSingular = bare.match(/^\/reservation\/([^/]+?)(\/reschedule)?\/?$/);
  if (reservationSingular) {
    return { kind: "path", path: `/reservations/${segment(reservationSingular[1])}${reservationSingular[2] ?? ""}${url.search}` };
  }
  // A paid bill's proof (MESITA-5400): the screen reads its id as a query
  // param, not a path segment.
  const payReceipt = bare.match(/^\/pay\/receipt\/([^/]+)$/);
  if (payReceipt) return { kind: "path", path: `/pay/receipt?id=${segment(payReceipt[1])}${url.search ? `&${url.search.slice(1)}` : ""}` };
  // Two old doors still printed on physical table QR codes (MESITA-5400):
  // a place's door opens the QR code screen for it; a bill's door follows
  // that bill directly, the same screen picking it up mid-ticket.
  const payPlace = bare.match(/^\/pay\/place\/([^/]+)$/);
  if (payPlace) return { kind: "path", path: `/pay/code?placeId=${segment(payPlace[1])}` };
  const payBill = bare.match(/^\/pay\/bill\/([^/]+)$/);
  if (payBill) return { kind: "path", path: `/pay/code?billId=${segment(payBill[1])}` };
  // The web's new addresses (MESITA-5438): Pay at /wallet, Bookings at
  // /reservations/<chip>, Integrations and ticket chips under Me. Each opens
  // the native screen its old address opened; the chips come before the
  // native /reservations/<id> pattern, which would read "past" as an id.
  if (bare === "/wallet") return { kind: "path", path: `/pay${url.search}` };
  if (bare === "/wallet/pay") {
    const from = url.searchParams.get("from");
    return { kind: "path", path: from ? `/pay/code?placeId=${encodeURIComponent(from)}` : "/pay/code" };
  }
  const walletBill = bare.match(/^\/wallet\/bill\/([^/]+)$/);
  if (walletBill) return { kind: "path", path: `/pay/code?billId=${segment(walletBill[1])}` };
  const walletReceipt = bare.match(/^\/wallet\/receipt\/([^/]+)$/);
  if (walletReceipt) return { kind: "path", path: `/pay/receipt?id=${segment(walletReceipt[1])}${url.search ? `&${url.search.slice(1)}` : ""}` };
  if (/^\/reservations\/(upcoming|past|calendar)$/.test(bare)) return { kind: "path", path: "/reservations" };
  if (bare === "/me/settings/integrations") return { kind: "path", path: "/me/integrations" };
  if (/^\/me\/tickets\/(vouchers|visits|gifts|all)$/.test(bare)) return { kind: "path", path: "/me/tickets" };
  // NO WEB PURCHASE FROM THE PHONE (MESITA-5885, after MESITA-5870): the
  // store builds sell nothing digital, so a link to a page that sells
  // (Premier's Upgrade, Add a place's checkout, Mesita One's Pro step) opens
  // the native screen beside it, which sells nothing, or nothing at all.
  const upgrade = bare.match(/^\/place\/([^/]+)\/upgrade$/);
  if (upgrade) return { kind: "path", path: `/place/${segment(upgrade[1])}` };
  // The web's reserve page carries the hidden Mesita One step (?pro=1).
  const reserveWeb = bare.match(/^\/place\/([^/]+)\/reserve$/);
  if (reserveWeb) {
    const query = new URLSearchParams(url.search);
    query.delete("pro");
    const rest = query.toString();
    return { kind: "path", path: `/reserve/${segment(reserveWeb[1])}${rest ? `?${rest}` : ""}` };
  }
  if (bare === "/search/add") return { kind: "path", path: `/place/add${url.search}` };
  if (bare === "/search/generate") {
    const gid = url.searchParams.get("gid");
    return { kind: "path", path: gid ? `/search?gid=${encodeURIComponent(gid)}` : "/search" };
  }
  if (WEB_PURCHASE.some((p) => p.test(bare))) return { kind: "ignore" };
  const path = bare + url.search;
  if (bare === "/open" || !isAppPath(bare)) return { kind: "path", path: `/open?page=${encodeURIComponent(path)}` };
  return { kind: "path", path };
}
