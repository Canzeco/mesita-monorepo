import { existsSync } from "node:fs";
import { TICKET_KINDS, ticketsHref } from "@/lib/ticket-kinds";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROUTE_MAP, isModalContractPath } from "@/lib/routes/map";
import { href as hrefTo } from "@/lib/routes/href";
import { homeRollTarget, partnersHostRoute, shouldGate } from "@/lib/supabase/middleware";
import {
  payPlaceFromNext,
  consumerAuthDestination,
  safeNextPath,
  withNext,
} from "@/lib/auth-redirect";
import {
  consumerCanBrowse,
  consumerNeedsLastName,
} from "@/lib/consumer-onboarding";
import { LEGACY_REDIRECTS } from "@/lib/legacy-redirects";
import { chain, firstRedirect } from "./redirect-resolver";
import { signActionFromNext } from "@/lib/sign-intent";
import nextConfig from "../../../next.config";

// Routing is contract, not implementation detail: five tabs, flat /me,
// top-level /place and /reservation — see Docs › Apps §A. These tests pin
// the contract, the helpers, the legacy→canonical redirect table, and the
// middleware auth wall so a rename or a "helpful cleanup" can't silently
// break bookmarks, shared place links, or the signed-out gate.
//
// Every retired address (the Second Stage's Visits, the old Wallet tab's
// children, Credits, Orders, Diamond, the Saved and Bookings tabs, …) is a
// redirect SOURCE here and nothing else: no key, no helper, no page.

const SHELL = join(__dirname, "..", "..", "app", "(shell)");

/** Every address the route map says RENDERS, with `:id` where a page takes
 *  one. The redirect table may point here and nowhere else. */
function liveAddresses(): Set<string> {
  return new Set([
    ...Object.values(ROUTE_MAP).map((r) => r.pattern.replace(/:[A-Za-z]+/g, ":id")),
    // Each kind of ticket is its own path (MESITA-3855).
    ...TICKET_KINDS.map(ticketsHref),
  ]);
}

describe("the redirect table", () => {
  // Every retired address a guest could still hold (a bookmark, an old push,
  // a printed QR) is a source in legacy-redirects.ts and nothing else, and it
  // lands on a page the route map says renders.
  it("names no live address as a source", () => {
    const live = liveAddresses();
    for (const r of LEGACY_REDIRECTS) {
      if (r.has?.length) continue; // fires only with its query; the page itself is not shadowed
      const address = r.source.replace(/:[A-Za-z]+(\([^)]*\))?\*?/g, ":id");
      expect(live.has(address), `${r.source} is a live page`).toBe(false);
    }
  });

  it("lands every source on a live page", () => {
    const live = liveAddresses();
    for (const r of LEGACY_REDIRECTS) {
      const dest = r.destination.split("?")[0]!.replace(/:[A-Za-z]+\*?/g, ":id");
      expect(live.has(dest), `${r.source} → ${r.destination} is not a page`).toBe(true);
    }
  });

  // A row whose target moves again in a later routing PR is a 307: browsers
  // keep a 308 for good, so a cached 308 would loop once the target forwards
  // back (MESITA-5441 → MESITA-5443).
  it("keeps every interim row temporary", () => {
    // Interim rows (MESITA-5441), and a bare address forwarding to its
    // default chip, whose default may change (MESITA-5442).
    const interim = ["/onboard", "/reservations", "/me/tickets"];
    for (const r of LEGACY_REDIRECTS) {
      const isInterim = interim.includes(r.source);
      if (isInterim) expect(r.permanent, `${r.source} must be permanent: false`).toBe(false);
    }
  });

  // A printed table QR, scanned signed out: the redirect runs first, so the
  // wall's `next` is the new shape, and Sign still names the place and the
  // Pay intent (MESITA-5443).
  it("keeps a printed QR's place and intent through sign-in", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const table = await nextConfig.redirects!();
    const landed = chain(table, `/pay?place=${id}`).at(-1)!;
    expect(landed).toBe(`/wallet/pay?from=${id}&place=${id}`);
    expect(payPlaceFromNext(landed)).toBe(id);
    expect(signActionFromNext(landed)).toBe("pay");
    expect(chain(table, `/pay/place/${id}`).at(-1)).toBe(`/wallet/pay?from=${id}`);
    expect(chain(table, "/pay?tab=prepay").at(-1)).toBe("/wallet?tab=prepay");
    expect(chain(table, `/pay?payment=${id}&checkout=s`).at(-1)).toBe(`/wallet/receipt/${id}?payment=${id}&checkout=s`);
    // A Loyalty Card or Send Gift is not paying.
    expect(signActionFromNext(`/wallet/place/${id}`)).toBe("plain");
    expect(signActionFromNext("/wallet/send")).toBe("plain");
  });

  // Bare /home and /home/places roll a tab in the proxy (MESITA-5442).
  it("rolls bare Home to one of its tabs, keeping the query", () => {
    expect(homeRollTarget("/home", "", 0.1)).toBe("/home/nearby");
    expect(homeRollTarget("/home", "", 0.6)).toBe("/home/popular");
    expect(homeRollTarget("/home/places", "", 0.9)).toBe("/home/social");
    // A dead place's notice never rolls Social, and other keys ride along.
    expect(homeRollTarget("/home", "?gone=abc&row=pizza", 0.9)).toBe("/home/popular?gone=abc&row=pizza");
    expect(homeRollTarget("/home/nearby", "", 0.1)).toBeNull();
    expect(homeRollTarget("/search", "", 0.1)).toBeNull();
  });

  it("answers /reservations from the table, not a page (MESITA-2475)", () => {
    expect(existsSync(join(SHELL, "reservations", "page.tsx"))).toBe(false);
  });

  // Pay is the address every Second Stage spelling lands on. If it ever
  // becomes a source itself, the tab 308s on every tap and never renders.
  it("never shadows a live address", async () => {
    const table = await nextConfig.redirects!();
    expect(table.find((r) => r.source === hrefTo("pay") && !r.has)).toBeUndefined();
    expect(hrefTo("pay")).toBe("/wallet");
    for (const address of liveAddresses()) {
      const concrete = address.replace(/:id/g, "sample");
      expect(firstRedirect(table, concrete), `${address} is shadowed`).toBeUndefined();
    }
  });
});

describe("path helpers", () => {
  it("builds detail paths from ids/slugs", () => {
    expect(hrefTo("place", { id: "abc-123" })).toBe("/place/abc-123");
    expect(hrefTo("reservation", { id: "r1" })).toBe("/reservation/r1");
  });

  it("keeps every Me box page out of the modal contract", () => {
    for (const [id, r] of Object.entries(ROUTE_MAP)) {
      if (!id.startsWith("me")) continue;
      const address = r.pattern.replace(/:[A-Za-z]+/g, "sample");
      expect(isModalContractPath(address), address).toBe(false);
    }
  });
});

describe("isModalContractPath (intercepted detail overlays)", () => {
  const modal = [
    "/place/abc",
    "/saved/place/abc", // legacy — redirects, but still intercepts first
    "/reservation/r1",
    "/saved/reservation/r1", // legacy
  ];
  const notModal = [
    "/",
    "/onboard",
    "/home",
    "/home/nearby",
    "/home/popular",
    "/home/social",
    "/discover/places",
    "/discover/social",
    "/search",
    "/search/chat", // Ask AI, its own page (MESITA-3991)
    "/search/chat/x",
    "/pay",
    "/reservations",
    "/me",
    "/me/profile",
    "/me/instagram",
    "/me/plan",
    "/me/connector",
    "/me/transactions",
    "/me/cards",
    "/me/refunds",
    "/me/notifications",
    "/me/reservations",
    "/me/favorites",
    "/me/saved",
    "/me/settings",
    "/me/help", // retired; 308s to Settings before it could intercept
    // Second Stage spellings 308 before they could ever intercept.
    "/new-visit",
    "/visit/t1",
    "/wallet",
    "/order",
    "/me/diamond",
    "/inbox/mine",
    "/subscribe/premium",
  ];

  it.each(modal)("%s renders as a modal", (p) => {
    expect(isModalContractPath(p)).toBe(true);
  });

  it.each(notModal)("%s is a plain surface", (p) => {
    expect(isModalContractPath(p)).toBe(false);
  });
});

// KILLED, NOT FORWARDED (Pato, 2026-11-14, MESITA-3862: "KILL THIS ATIVITY
// LINK"): no redirect catches any /activity address.
describe("/activity is gone", () => {
  it("no redirect source catches an /activity address", async () => {
    const table = await nextConfig.redirects!();
    for (const address of [
      "/activity",
      "/activity/notifications",
      "/activity/visit/t1",
      "/activity/credit/p1/voucher.1",
    ]) {
      expect(firstRedirect(table, address), address).toBeUndefined();
    }
    expect(existsSync(join(SHELL, "activity"))).toBe(false);
  });
});

describe("middleware auth wall (shouldGate)", () => {
  const walled = [
    "/me",
    "/me/anything",
    // Pay is a tab: a signed-out tap gets the edge redirect with its own
    // `next`, like every other personal surface.
    "/pay",
    "/wallet",
    // Buy Credits' place list (MESITA-4096); it was a legacy 308 to /wallet.
    "/wallet/buy",
    "/reservations",
    "/reservation/r1",
    "/inbox/mine",
    "/inbox/global",
    // Every personal shell tab is walled at the edge (MESITA-3013).
    "/home",
    // Ask is a paid model call (MESITA-4246).
    "/search/chat",
    "/place/abc/reserve",
  ];
  // ANONYMOUS MODE (MESITA-4246): Home, Social, Search, a place and Sign
  // open with no session. The kill switch walls them again.
  const openToAnonymous = ["/home/nearby", "/home/popular", "/home/social", "/search", "/place/abc", "/sign"];

  it.each(openToAnonymous)("%s is open to an anonymous visitor", (p) => {
    expect(shouldGate(p)).toBe(false);
  });

  it.each(openToAnonymous.filter((p) => p !== "/sign"))("%s is walled again with ANONYMOUS_BROWSE=off", (p) => {
    expect(shouldGate(p, false)).toBe(true);
  });
  // "Ungated at middleware" — NOT "public". Everything under app/(shell) is
  // still walled by that layout's own getUser() check. Only "/" and
  // "/onboard" are reachable signed-out.
  const ungatedAtMiddleware = [
    "/",
    "/discover/places", // 308s to /home/places
    "/discover/social", // 308s to /home/social (MESITA-2597)
    "/discover/chat", // 308s to /search (MESITA-4480)
    "/discover/favs", // 308s to Home (MESITA-2383)
    "/onboard",
    // Not gated but also unreachable as pages — next.config 308s them to a
    // canonical destination that IS gated.
    "/new-visit",
    "/visit/t1",
    "/order",
    "/gift/1234567890",
    "/qr",
    "/rewards",
    "/rewards/ticket/t1",
    "/profile",
    "/notifications",
    "/ticket/t1",
    "/invite",
    "/subscribe",
    "/subscribe/premium",
  ];

  it.each(walled)("%s requires a session", (p) => {
    expect(shouldGate(p)).toBe(true);
  });

  it.each(ungatedAtMiddleware)("%s passes middleware ungated", (p) => {
    expect(shouldGate(p)).toBe(false);
  });

  it("does not gate by loose prefix (“/mesita” is not “/me”)", () => {
    expect(shouldGate("/mesita")).toBe(false);
    expect(shouldGate("/payments")).toBe(false);
  });
});

// The destination a guest opened has to survive three hops — the auth wall,
// /auth/post-signin, and /onboard — or a shared place link silently becomes
// "welcome to the home tab". These pin the plumbing and the open-redirect
// guard that every hop shares.
// partners.mesita.ai (MESITA-5772): its pages are reachable on that host
// only, and the consumer app's screens are not reachable there.
describe("the partners host rule (partnersHostRoute)", () => {
  const PARTNERS = "partners.mesita.ai";

  it("serves the console at / on the partners host", () => {
    expect(partnersHostRoute(PARTNERS, "/")).toEqual({ kind: "rewrite", path: "/partners" });
    expect(partnersHostRoute("partners.mesita.ai:443", "/")).toEqual({ kind: "rewrite", path: "/partners" });
  });

  it.each(["/home/nearby", "/me", "/wallet", "/place/x", "/partners"])(
    "never serves the consumer screen %s on the partners host",
    (p) => {
      const route = partnersHostRoute(PARTNERS, p);
      expect(route.kind).toBe("rewrite");
      expect(route.kind === "rewrite" && route.path.startsWith("/partners/")).toBe(true);
    },
  );

  it("passes the shared sign-in round trip", () => {
    for (const p of ["/auth/callback", "/auth/post-signin", "/auth/clear-session", "/api/version"]) {
      expect(partnersHostRoute(PARTNERS, p)).toEqual({ kind: "shared" });
    }
  });

  it("sends the consumer onboarding hop back to the console", () => {
    expect(partnersHostRoute(PARTNERS, "/sign")).toEqual({ kind: "redirect", path: "/" });
  });

  it.each(["mesita.ai", "www.mesita.ai", "business.mesita.ai", null])(
    "answers 404 for the partners pages on %s",
    (host) => {
      expect(partnersHostRoute(host, "/partners")).toEqual({ kind: "not_found" });
      expect(partnersHostRoute(host, "/partners/x")).toEqual({ kind: "not_found" });
      expect(partnersHostRoute(host, "/home/nearby")).toEqual({ kind: "consumer" });
      expect(partnersHostRoute(host, "/partnership")).toEqual({ kind: "consumer" });
    },
  );
});

describe("?next= threading (safeNextPath / withNext)", () => {
  it("accepts in-app paths, with params", () => {
    expect(safeNextPath("/place/abc")).toBe("/place/abc");
    expect(safeNextPath("/place/abc?ref=ig")).toBe("/place/abc?ref=ig");
  });

  it("rejects anything that could leave our origin", () => {
    for (const hostile of [
      "//evil.com",
      "https://evil.com",
      "http://evil.com",
      "evil.com",
      // A browser reads a backslash as a slash (MESITA-4246).
      "/\\evil.com",
      "%2F%2Fevil.com",
      "/%2F/evil.com",
      "/%5Cevil.com",
      "/ok\tx",
      "",
      undefined,
      null,
    ]) {
      expect(safeNextPath(hostile)).toBeNull();
    }
  });

  it("appends an encoded next, or nothing when there's no safe target", () => {
    expect(withNext("/onboard", "/place/abc?ref=ig")).toBe(
      "/onboard?next=%2Fplace%2Fabc%3Fref%3Dig",
    );
    expect(withNext("/onboard", null)).toBe("/onboard");
    expect(withNext("/onboard", "//evil.com")).toBe("/onboard");
  });

  it("survives the wall → post-signin → onboard round trip", () => {
    // (shell) gate on a signed-out deep link…
    const wall = withNext("/", "/place/abc?ref=ig");
    expect(wall).toBe("/?next=%2Fplace%2Fabc%3Fref%3Dig");
    // …root page hands it to post-signin…
    const afterAuth = consumerAuthDestination(
      new URL(wall, "https://mesita.ai").searchParams.get("next") ?? undefined,
    );
    expect(afterAuth).toBe("/auth/post-signin?next=%2Fplace%2Fabc%3Fref%3Dig");
    // …which parks it on /sign for an unfinished profile…
    const target = new URL(afterAuth, "https://mesita.ai").searchParams.get(
      "next",
    );
    expect(withNext(hrefTo("sign"), target)).toBe(
      "/sign?next=%2Fplace%2Fabc%3Fref%3Dig",
    );
    // …and the form finally lands on the original link.
    expect(safeNextPath(target)).toBe("/place/abc?ref=ig");
  });
});

describe("consumer onboarding gates", () => {
  const complete = {
    first_name: "Ana",
    last_name: "Ruiz",
    birth_year: 1995,
    sex: "female",
  };

  // What the Reserve page renders its one extra field from.
  it("flags the last name as the only field a booking surface asks for", () => {
    expect(consumerNeedsLastName(complete)).toBe(false);
    expect(consumerNeedsLastName({ ...complete, last_name: null })).toBe(true);
    expect(consumerNeedsLastName({ ...complete, last_name: "" })).toBe(true);
  });

  it("treats a missing profile as past neither gate", () => {
    expect(consumerCanBrowse(null)).toBe(false);
    expect(consumerCanBrowse(undefined)).toBe(false);
  });
});
