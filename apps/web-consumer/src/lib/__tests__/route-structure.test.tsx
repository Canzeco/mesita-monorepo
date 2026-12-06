import { readdirSync, existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ROUTE_MAP, type RouteId, isModalContractPath, isOpenToAnonymous, parentHref, routeFor, tabFor } from "@/lib/routes/map";
import { href as hrefTo } from "@/lib/routes/href";
import { shouldGate } from "@/lib/supabase/middleware";
import { LEGACY_REDIRECTS } from "@/lib/legacy-redirects";
import { chain, firstRedirect, sampleFor } from "./redirect-resolver";
import { TICKET_KINDS } from "@/lib/ticket-kinds";
import {
  ME_HUB_GRID,
  ME_HUB_PARTNERS,
  ME_HUB_SETTINGS,
  meHubEntries,
  meHubGrid,
} from "@/app/(shell)/me/hub-tiles";
import nextConfig from "../../../next.config";

// STRUCTURAL route guards (MESITA-1062 S0).
//
// These are deliberately NOT assertions about the current route map — that is
// consumer-route-contract.test.ts's job, and it pins values with toEqual. These
// assert INVARIANTS about the shape of the routing tree, so they keep holding
// while the map underneath them changes.
//
// Every test here is GREEN on main today. That is the point: each one goes RED
// the moment the routing migration breaks the thing it guards. A guard written
// after the rename teaches you nothing, because you have no idea whether it
// ever would have caught the mistake.
//
// Each test names the failure it exists to catch. If one goes red, read that
// line before "fixing" the test.

const APP_DIR = join(__dirname, "..", "..", "app");
const SHELL = join(APP_DIR, "(shell)");
const COMPONENTS = join(__dirname, "..", "..", "components", "consumer");

/** Recursively collect dirs whose basename matches `pred`. */
function findDirs(root: string, pred: (name: string) => boolean): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (!statSync(full).isDirectory()) continue;
      if (pred(entry)) out.push(full);
      walk(full);
    }
  };
  walk(root);
  return out;
}

/** Every page.tsx under app/, as a path relative to app/. */
function allPages(): string[] {
  const out: string[] = [];
  const walk = (dir: string, rel: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full, rel ? `${rel}/${entry}` : entry);
      } else if (entry === "page.tsx") {
        out.push(rel ? `${rel}/page.tsx` : "page.tsx");
      }
    }
  };
  walk(APP_DIR, "");
  return out;
}

/** The URL a page.tsx serves: route groups and parallel slots dropped,
 *  `[id]` kept so `:id` destinations can be lined up against it. */
function pageUrl(page: string): string {
  return (
    "/" +
    page
      .replace(/\/?page\.tsx$/, "")
      .split("/")
      .filter((seg) => seg && !seg.startsWith("(") && !seg.startsWith("@"))
      .join("/")
  );
}

// ── T1 — the auth wall is STRUCTURAL ────────────────────────────────────────
//
// (shell)/layout.tsx runs getUser() and every route inside the segment
// inherits it. That inheritance is the wall — NOT middleware's
// PROTECTED_PREFIXES, which is only an edge fast path (see the comment at the
// top of lib/supabase/middleware.ts). So the security property is exactly
// "the page lives under (shell)", and a new route authored outside it is
// unauthenticated by construction.
describe("T1 — every page lives inside the (shell) auth segment", () => {
  // The only routes that may sit outside, each for a stated reason.
  const EXEMPT = new Set([
    "page.tsx", // "/" — the sign-in surface itself
    "onboard/page.tsx", // pre-profile, gated on session not profile
    "auth/post-signin/page.tsx", // the redirect hop that establishes session
    // partners.mesita.ai (MESITA-5772): signed out it is the sign-in, signed
    // in the console; the partner Edge Functions are its wall.
    "(partners)/partners/page.tsx",
    // Its other three entries (MESITA-5788): signed out they go to `/`.
    "(partners)/partners/code/page.tsx",
    "(partners)/partners/purchases/page.tsx",
    "(partners)/partners/payouts/page.tsx",
  ]);

  it("catches a route authored outside the auth wall", () => {
    const outside = allPages().filter(
      (p) => !p.startsWith("(shell)/") && !EXEMPT.has(p),
    );
    expect(outside).toEqual([]);
  });
});

// ── T2 — an intercepted route must be allowed to PAINT ──────────────────────
//
// SlideOverShell opens with
// `if (!isModalContractPath(pathname)) return null`. It is the only
// consumer of that predicate, and it is mounted only from
// @modal/(.)X/layout.tsx. So adding an intercept directory WITHOUT adding its
// path to the predicate ships a silently blank modal: the URL changes, the
// page underneath stays, nothing opens. Typecheck, build and the contract test
// all stay green.
//
// ONE DIRECTION ONLY. The reverse is not an invariant: the predicate carries
// the two /saved/ legacy prefixes with no intercept directory behind them,
// deliberately — they 308 to the canonical detail, which intercepts.
describe("T2 — every @modal intercept is allowed by isModalContractPath", () => {
  it("catches the blank-modal trap", () => {
    const modalRoot = join(SHELL, "@modal");
    const intercepts = findDirs(modalRoot, (n) => n.startsWith("(.)"));

    const blank = intercepts
      // Only LEAF intercepts render — an intermediate dir like (.)place is
      // just structure holding [id]; it has no page and paints nothing.
      .filter((dir) => existsSync(join(dir, "page.tsx")))
      .map((dir) => {
        // (shell)/@modal/(.)place/[id] -> /place/sample-id
        const rel = dir.slice(modalRoot.length + 1);
        const path =
          "/" +
          rel
            .replace(/\(\.\)/g, "")
            .split("/")
            .map((seg) => (seg.startsWith("[") ? "sample-id" : seg))
            .filter(Boolean)
            .join("/");
        return { dir: rel, path, allowed: isModalContractPath(path) };
      })
      .filter((x) => !x.allowed);

    expect(blank).toEqual([]);
  });
});

// ── T3 — every intercept needs its hard twin ────────────────────────────────
//
// Route interception is SOFT-NAVIGATION ONLY: Next generates the rewrite with
// `has: [{ type: "header", key: "next-url" }]`. A cold load, a reload, or a
// pasted link sends no such header, so no rewrite fires and the REAL route
// renders full-page. If that real route does not exist, the link 404s — or
// worse, falls through to a catch-all and silently lands somewhere wrong.
describe("T3 — every @modal intercept has a hard route to fall back to", () => {
  it("catches a shared link that opens nothing", () => {
    const modalRoot = join(SHELL, "@modal");
    const missing = findDirs(modalRoot, (n) => n.startsWith("(.)"))
      .map((dir) => dir.slice(modalRoot.length + 1).replace(/\(\.\)/g, ""))
      // Only leaf intercepts own a page; intermediate dirs are just structure.
      .filter((rel) => existsSync(join(modalRoot, `(.)${rel}`, "page.tsx")))
      .filter((rel) => !existsSync(join(SHELL, rel, "page.tsx")));

    expect(missing).toEqual([]);
  });
});

// ── T4 — no redirect points into the void ───────────────────────────────────
//
// `next build` does NOT validate redirect destinations. A 308 to a route that
// does not exist is a 404 with extra steps, and it is invisible until someone
// follows an old link.
describe("T4 — every redirect destination resolves", () => {
  it("catches a dangling 308 and any redirect cycle", async () => {
    const redirects = LEGACY_REDIRECTS;
    const sources = new Set(redirects.map((r) => r.source));

    // A destination resolves if a real page matches it, or if it is itself a
    // redirect source (a legal one-hop chain).
    const pages = allPages().map(pageUrl);

    const resolves = (dest: string) => {
      if (sources.has(dest)) return true;
      // :id / :tab params in a destination correspond to [id] / [tab] segments.
      // A `?tab=` query picks a tab of the page (MESITA-2521).
      const normalized = dest.split("?")[0].replace(/:[a-zA-Z]+/g, "[param]");
      // A page's [segment] also takes a literal one: /me/tickets/visits is
      // /me/tickets/[kind] (MESITA-3855).
      const want = normalized.replace(/\/$/, "").split("/");
      return pages.some((page) => {
        const p = page.replace(/\[[^\]]+\]/g, "[param]");
        if (p === normalized || p === normalized.replace(/\/$/, ""))
          return true;
        const got = p.split("/");
        return (
          got.length === want.length &&
          got.every(
            (seg, i) =>
              seg === want[i] || (seg === "[param]" && want[i] !== ""),
          )
        );
      });
    };

    const dangling = redirects
      .filter((r) => !resolves(r.destination))
      .map((r) => `${r.source} -> ${r.destination}`);

    expect(dangling).toEqual([]);
  });

  it("terminates every chain in at most two hops", async () => {
    const redirects = await nextConfig.redirects!();
    for (const row of redirects) {
      const path = chain(redirects, sampleFor(row));
      const shown = path.join(" → ");
      expect(new Set(path).size, `redirect cycle: ${shown}`).toBe(path.length);
      expect(
        path.length - 1,
        `redirect chain too long: ${shown}; re-point ${row.source} to ${path[path.length - 1]}`,
      ).toBeLessThanOrEqual(2);
    }
  });
});

// ── T5 — exactly one bottom-nav tab lights, on every surface ────────────────
//
// The failure this exists for: a DETAIL route that stops nesting under its
// tab's prefix silently lights NOTHING. Nothing else catches it — not tsc, not
// the contract test, not the build. /reservation/[id] lighting Me while living
// outside /me is precisely that shape, so this matrix is the only mechanism
// that can hold it.
//
// Renders the real component with renderToStaticMarkup (react-dom/server is
// already a direct dependency; vitest runs environment:node) and reads the
// active tab off the underline span that only the active item renders.
describe("T5 — exactly one tab lights per surface", () => {
  async function activeTabFor(pathname: string): Promise<string[]> {
    vi.resetModules();
    vi.doMock("next/navigation", () => ({
      usePathname: () => pathname,
      useRouter: () => ({ push: () => {}, back: () => {} }),
    }));
    const { BottomNav } = await import("@/components/consumer/BottomNav");
    const html = renderToStaticMarkup(<BottomNav />);
    // The active item renders a `bg-primary absolute -top-2` underline span;
    // pull the label out of each nav item and keep the ones that carry it.
    const items = html.split("<a ").slice(1);
    return items
      .filter((chunk) => chunk.includes("-top-2"))
      .map((chunk) => {
        const m = chunk.match(/text-center">([^<]+)</);
        return m ? m[1] : "?";
      });
  }

  const MATRIX: [string, string][] = [
    ["/home/nearby", "Home"],
    ["/home/popular", "Home"],
    ["/home/social", "Home"],
    ["/search/chat", "Search"],
    ["/place/abc", "Home"],
    ["/search", "Search"],
    // The money tab (label Pay again since MESITA-4265) lights for /pay and every
    // money address under it (MESITA-3614).
    ["/wallet", "Pay"],
    ["/wallet/pay", "Pay"],
    ["/wallet/bill/t1", "Pay"],
    ["/wallet/receipt/r1", "Pay"],
    // The Wallet is Pay's lower half (MESITA-4199): /wallet, its Loyalty Cards,
    // gift links and the Share page light it too.
    ["/wallet/p1", "Pay"],
    ["/wallet/gift/g1", "Pay"],
    // Activity's chips are Me's pages (MESITA-3855): they and a ticket light
    // Me. Reservations are the Bookings tab (MESITA-5055).
    ["/me/notifications", "Me"],
    ["/me/tickets/vouchers", "Me"],
    ["/me/tickets/visits/t1", "Me"],
    ["/reservations/upcoming", "Bookings"],
    ["/reservations/past", "Bookings"],
    ["/reservations/calendar", "Bookings"],
    ["/reservation/r1", "Bookings"],
    ["/me", "Me"],
  ];

  it.each(MATRIX)("%s lights exactly %s", async (path, expected) => {
    const lit = await activeTabFor(path);
    expect(lit).toEqual([expected]);
  });

  // Non-overlap is currently naming luck (/pay vs /place share no prefix that
  // the matcher reads). Pin it so a future rename that creates an overlap
  // fails here.
  it("never lights two tabs at once", async () => {
    for (const [path] of MATRIX) {
      expect((await activeTabFor(path)).length, path).toBe(1);
    }
  });

  // THE SECOND STAGE IS A SET OF REDIRECT SOURCES AND NOTHING ELSE (Pato,
  // MESITA-2087). Every address below shipped to production. Each one must be
  // caught by next.config — first match, as Next fires it — and land on a
  // page in ONE hop. A missing entry is a 404 on a printed QR; a dangling one
  // is a 404 with extra steps.
  it.each([
    "/new-visit",
    "/visit/t1",
    // The old Wallet tab's children land on Pay (MESITA-3631). /wallet/buy
    // is a live page again (MESITA-4096).
    "/wallet/balance/bal_1",
    "/credits",
    "/order",
    "/rewards",
    "/qr",
    "/ticket/t1",
    "/gift/1234567890",
    // No Class page (MESITA-4709).
    "/me/class",
    "/me/diamond",
    "/me/settings/metrics",
    // Me › Transactions is Me › Tickets (MESITA-3855).
    "/me/transactions",
    // /activity is killed, not redirected (MESITA-3862); /share is a live
    // tab again (MESITA-3867).
  ])("%s is a redirect source that resolves in one hop", async (address) => {
    const redirects = await nextConfig.redirects!();
    const hit = firstRedirect(redirects, address);
    expect(hit, `${address} has no redirect`).toBeDefined();
    const pages = new Set(
      allPages().map((p) => pageUrl(p).replace(/\[[^\]]+\]/g, ":id")),
    );
    expect(
      pages.has(hit!.destination.replace(/:[A-Za-z]+/g, ":id")),
      `${address} → ${hit!.destination} is not a page`,
    ).toBe(true);
  });
});

// The bar is Home · Search · Pay · Me (Pato, MESITA-3726: "cuatro pestañas,
// Home, Search, Pay y Me. Wallet va dentro de Pay"; Wallet held a fifth tab
// in MESITA-3722, and from MESITA-3295 to MESITA-3631), and Pay is a LINK
// like the others — the
// tab wears no tag (MESITA-3124). Two things MESITA-1119 cared about are
// unchanged below: no class stamped into Me, and no Agents tab.
describe("the bar is Home · Search · Pay · Bookings · Me", () => {
  async function renderNav(pathname: string): Promise<string> {
    vi.resetModules();
    vi.doMock("next/navigation", () => ({
      usePathname: () => pathname,
      useRouter: () => ({ push: () => {}, back: () => {} }),
    }));
    const { BottomNav } = await import("@/components/consumer/BottomNav");
    return renderToStaticMarkup(<BottomNav />);
  }

  async function tabLabels(): Promise<string[]> {
    const html = await renderNav("/search");
    return [...html.matchAll(/text-center">([^<]+)</g)].map((m) => m[1]);
  }

  it("is exactly Home · Search · Pay · Bookings · Me (MESITA-5055)", async () => {
    expect(await tabLabels()).toEqual([
      "Home",
      "Search",
      "Pay",
      "Bookings",
      "Me",
    ]);
  });

  it("the @modal host stacks over the body only, not BottomNav (MESITA-2747)", () => {
    const src = readFileSync(join(SHELL, "layout.tsx"), "utf8");
    const bottomNavAt = src.indexOf("<BottomNav />");
    const modalAt = src.indexOf("{modal}");
    expect(bottomNavAt).toBeGreaterThan(modalAt);
    // The body box is the screen stage since MESITA-3644: the modal host
    // closes inside it, before the bar.
    expect(src).toMatch(
      /<ScreenStage>[\s\S]*\{modal\}[\s\S]*<\/ScreenStage>[\s\S]*<BottomNav \/>/,
    );
    expect(readFileSync(join(COMPONENTS, "BottomNav.tsx"), "utf8")).toContain(
      "pointer-events-auto",
    );
  });

  it("keeps Visit, Order and Activity off the bar", async () => {
    const labels = await tabLabels();
    expect(labels).not.toContain("Visit");
    expect(labels).not.toContain("Order");
    expect(labels).not.toContain("Activity");
  });

  // Five <a> tabs and no button: the Wallet is Pay's lower half (MESITA-4199);
  // Share is a page Pay opens.
  it("draws five links and no button", async () => {
    const html = await renderNav("/search");
    expect(html.split("<a ").slice(1)).toHaveLength(5);
    expect(html).not.toContain('href="/pay"');
    expect(html.split("<button").slice(1)).toHaveLength(0);
  });

  it("does not stamp class into Me and does not add an Agents tab", async () => {
    const labels = await tabLabels();
    expect(labels.some((l) => l.includes("·"))).toBe(false);
    expect(labels).not.toContain("Agents");
    expect(labels).not.toContain("Agent");
  });

  // Every tab's href is a live page, never a redirect source — a tab that
  // 308s costs a hop on every tap and lights nothing while it runs.
  it("points every tab at its own live default", async () => {
    const html = await renderNav("/me");
    const hrefs = [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(hrefs).toEqual([
      hrefTo("home"),
      hrefTo("search"),
      hrefTo("pay"),
      hrefTo("reservationsUpcoming"),
      hrefTo("me"),
    ]);
    const redirects = await nextConfig.redirects!();
    expect(
      hrefs.filter((h) => firstRedirect(redirects, h)),
    ).toEqual([]);
    const pages = new Set(allPages().map(pageUrl));
    for (const href of hrefs) expect(pages, href).toContain(href);
  });
});

// ── T5b — Home's header and Search's header ────────────────────────────────
// HOME'S HEADER IS THE LOGO AND THE LOCATION (MESITA-2405: the location is its
// only control; MESITA-2470: the Mesita logo beside it, for brand identity).
// Social and Favorites are rows of the catalog's column; Home has no pills. Search's header is one bar
// (query · Ask AI · locate, MESITA-2999) over a row of family chips.
describe("T5b — Home's header and Search's header", () => {
  it('Home\'s header is the name "Mesita" with its Beta tag, then the location picker, and nothing else', () => {
    const tabs = readFileSync(join(COMPONENTS, "ModeTabs.tsx"), "utf8");
    // The white band (BrandHeader, MESITA-2524/2531) holds the name and the tab's
    // own control; Home's is the location picker alone.
    expect(tabs).toMatch(
      /data-home-header>[\s\S]*?<span[\s\S]*?data-home-wordmark\s*>\s*<span aria-hidden="true">\s*Mesita\s*<MesitaBetaTag \/>\s*<\/span>\s*<span className="sr-only">Mesita Beta<\/span>\s*<\/span>\s*\{children\}\s*<\/div>/,
    );
    expect(tabs).toMatch(
      /<BrandHeader>\s*<LocationPicker \/>\s*<\/BrandHeader>/,
    );
    expect(tabs).not.toContain("HOME_MODES");
    const layout = readFileSync(
      join(SHELL, "(discovery)", "home", "layout.tsx"),
      "utf8",
    );
    expect(layout).toContain("<ModeTabs />");
  });

  // Search's header opens Ask AI. Its order is UI layout, not pinned (MVP
  // test rule, MESITA-2999). Ask AI is a popup over Search, not a page
  // (MESITA-4480).
  it("Search's header opens Ask AI as a popup, and Ask AI has no page", () => {
    const header = readFileSync(
      join(COMPONENTS, "search", "SearchHeader.tsx"),
      "utf8",
    );
    expect(header).toContain("<AskAiModal");
    // The pill reads "AI" (MESITA-4496); the popup it opens is still Ask AI.
    expect(header).toContain("<span>AI</span>");
    expect(header).toContain('aria-label="Ask AI"');
    expect(header).not.toContain("searchChat");
    expect(
      existsSync(join(SHELL, "(discovery)", "search", "chat", "page.tsx")),
    ).toBe(false);
    expect(existsSync(join(SHELL, "@modal", "(.)search"))).toBe(false);
  });

  // Home is three tabs, each an address (MESITA-2597; Nearby and Popular
  // since MESITA-5436, Pato: "directly load home/nearby or home/popular or
  // home/social"). CatalogRails is mounted by Home's LAYOUT, so a tab switch
  // keeps its state; the pages only claim the addresses. /home and
  // /home/places are one-hop redirects to Nearby. No pane of Home is Soon.
  it("Home is /home/nearby, /home/popular and /home/social; bare /home and /home/places roll in the proxy (MESITA-5442)", async () => {
    expect(hrefTo("home")).toBe("/home/nearby");
    expect(hrefTo("homePopular")).toBe("/home/popular");
    expect(hrefTo("homeSocial")).toBe("/home/social");
    const pages = new Set(allPages().map(pageUrl));
    expect(pages).toContain("/home/nearby");
    expect(pages).toContain("/home/popular");
    expect(pages).toContain("/home/social");
    expect(pages).not.toContain("/home/places");
    expect(pages).not.toContain("/home/rows");
    expect(pages).not.toContain("/home");
    expect(pages).not.toContain("/discover");
    expect(pages).not.toContain("/discover/places");
    const redirects = await nextConfig.redirects!();
    // No row catches them, so the proxy's roll (homeRollTarget) answers.
    expect(firstRedirect(redirects, "/home")).toBeUndefined();
    expect(firstRedirect(redirects, "/home/places")).toBeUndefined();
    expect(firstRedirect(redirects, "/home/places?row=all")?.destination).toBe(hrefTo("homePopular"));
    const layout = readFileSync(
      join(SHELL, "(discovery)", "home", "layout.tsx"),
      "utf8",
    );
    expect(layout).toContain("<CatalogRails />");
    for (const tab of ["nearby", "popular", "social"]) {
      const page = readFileSync(
        join(SHELL, "(discovery)", "home", tab, "page.tsx"),
        "utf8",
      );
      expect(page).toContain("return null;");
      expect(page).not.toContain("HomeSoon");
    }
    const rails = readFileSync(
      join(COMPONENTS, "home", "CatalogRails.tsx"),
      "utf8",
    );
    expect(rails).not.toContain("<HomeSoon");
    expect(rails).toContain("return shell(<SocialFeed />);");
    expect(rails).not.toContain("router.push");
    expect(new Set(allPages().map(pageUrl))).not.toContain("/discover/social");
    const soon = readFileSync(join(COMPONENTS, "home", "HomeSoon.tsx"), "utf8");
    expect(soon).toContain("is coming soon");
  });

  // Chat left Home for Search (MESITA-2401), then left its page for a
  // popup (MESITA-4480): no page, one hop onto Search.
  it("/discover/chat and /search/chat have no page and 308 to /search", async () => {
    for (const source of ["/discover/chat", "/search/chat"]) {
      const hop = (await nextConfig.redirects!()).find(
        (r) => r.source === source,
      );
      expect(hop?.destination, source).toBe(hrefTo("search"));
    }
    expect(
      existsSync(join(SHELL, "(discovery)", "discover", "chat", "page.tsx")),
    ).toBe(false);
    expect(
      existsSync(join(SHELL, "(discovery)", "search", "chat", "page.tsx")),
    ).toBe(false);
  });

  // Swipe (MESITA-2166), Scroll (MESITA-2163), Catalog's old Feed address,
  // Favorites (MESITA-2383) and Social (MESITA-2474) left; Places itself
  // became /home (MESITA-2475), then /home/places, and Social /home/social
  // (MESITA-2597).
  it.each(["places", "swipe", "scroll", "feed", "favs", "social"])(
    "/discover/%s has no page and 308s to Home",
    async (seg) => {
      const hop = (await nextConfig.redirects!()).find(
        (r) => r.source === `/discover/${seg}`,
      );
      expect(hop?.destination).toBe(
        seg === "social" ? hrefTo("homeSocial") : hrefTo("home"),
      );
      expect(
        existsSync(join(SHELL, "(discovery)", "discover", seg, "page.tsx")),
      ).toBe(false);
    },
  );

  // The Places test tab (MESITA-2402) is deleted (MESITA-2405).
  it("/discover and /places have no page and 308 to Home", async () => {
    const bare = (await nextConfig.redirects!()).find(
      (r) => r.source === "/discover",
    );
    expect(bare?.destination).toBe(hrefTo("home"));
    expect(existsSync(join(SHELL, "(discovery)", "discover"))).toBe(false);
    const hop = (await nextConfig.redirects!()).find(
      (r) => r.source === "/places",
    );
    expect(hop?.destination).toBe(hrefTo("home"));
    expect(existsSync(join(SHELL, "(discovery)", "places", "page.tsx"))).toBe(
      false,
    );
  });
});

// ── T6 — Activity is pages on Me, not a container ──────────────────────────
//
// This used to pin InboxSectionNav.SECTIONS, the hand-listed pill row a guest
// actually saw, because the contract's key order pinned nothing at runtime.
// MESITA-1626 deleted the row and the container under it: the Me boxes each
// deep-linked past that nav into one section, so its only job was asking the
// guest to re-choose what they had just chosen.
//
// The same class of bug still exists one layer over — a box wired to the wrong
// page, or a page dropped in a refactor — so the pin moves rather than dies.
describe("T6 — Activity's chips are Me's pages (MESITA-3855)", () => {
  // The page and its cells: the cells are hub-tiles.tsx's rows since
  // MESITA-2701, which ProfileClient and /me's loading.tsx both map.
  const ME = ["ProfileClient.tsx", "hub-tiles.tsx"]
    .map((f) => readFileSync(join(SHELL, "me", f), "utf8"))
    .join("\n");

  it("Me opens Notifications and Tickets, and nothing under /activity", () => {
    const hrefs = ME_HUB_GRID.map((c) => c.href);
    expect(hrefs.filter((h) => h.startsWith("/activity"))).toEqual([]);
    for (const page of ["notifications", "tickets/visits"]) {
      expect(hrefs, page).toContain(`/me/${page}`);
      expect(existsSync(join(SHELL, "me", page, "page.tsx")), page).toBe(true);
    }
    // Reservations is the bar's Bookings tab, not a Me box (MESITA-5220).
    expect(existsSync(join(SHELL, "reservations", "upcoming", "page.tsx"))).toBe(true);
    expect(existsSync(join(SHELL, "activity"))).toBe(false);
    expect(ME).not.toContain("SAVED_TAB_HREF");
    expect(ME).not.toMatch(/<(AlertsModal|VisitsModal|BookingsModal)\b/);
  });

  it("Tickets has three kinds: Vouchers · Visits · Gifts; Refunds is a Settings page (MESITA-3855, MESITA-4402, MESITA-4766)", () => {
    // Gifts split into Gifts-In and Gifts-Out (MESITA-3941), one list
    // again (MESITA-4036). Stories left with Instagram Stories (MESITA-4766).
    expect([...TICKET_KINDS]).toEqual(["vouchers", "visits", "gifts"]);
  });

  it("no box routes into a container any more", () => {
    expect(ME).not.toContain("CONSUMER_ROUTES.inbox");
  });

  it("the /inbox route tree is gone from the app", () => {
    expect(existsSync(join(SHELL, "inbox"))).toBe(false);
  });
});

// ── T8 — the destination grid holds only things that work ──────────────────
//
// Me is a grid of ten cells (MESITA-3867; nine under MESITA-3855; eight under MESITA-3821, seven
// under MESITA-3771, thirteen before that) (MESITA-1628, MESITA-3450,
// MESITA-3465). Every cell is a live door (MCP's Soon cell became
// Integrations, MESITA-3954).
// Plan read Soon under MESITA-3855 and opens again since it is sold
// (MESITA-3870). Ten again with Welcome (MESITA-5748).
describe("T8 — Me's grid is ten cells and the Partners row, every one a live door", () => {
  const ME = readFileSync(join(SHELL, "me", "ProfileClient.tsx"), "utf8");
  // THE CELLS ARE DATA (MESITA-2701): hub-tiles.tsx's ME_HUB_GRID and
  // ME_HUB_SETTINGS, the one source ProfileClient and /me's loading.tsx both
  // map, so the fallback draws the page's own cells. These read the cells.
  /** Every cell, in render order: the grid, then Settings. */
  const cells = () => [...ME_HUB_GRID, ME_HUB_SETTINGS];
  const gridTitles = () => cells().map((cell) => cell.title);

  it("renders ten cells in Pato's order", () => {
    // The page draws the rows, as DestTiles, and nothing else below the bar.
    expect(ME).toContain("<MeHubFrame");
    expect(ME).toContain("<DestTile");
    expect([...ME.matchAll(/<DestTile\b/g)]).toHaveLength(1);
    // Pato, MESITA-2562: Profile Instagram / Class Plan / Notifications
    // Reservations / Favorites Connector / Settings. PROFILE LEADS (Pato,
    // 2026-09-08): the header states the identity, so the first cell is the
    // one that edits it. Support is a group on Settings (MESITA-2169).
    // MESITA-3855: Activity left the bar, its pages came to Me. MESITA-3880:
    // Share is on the bar only ("remove share button from here is redundant").
    // MESITA-4306: Class left ("LETS REMOVE THE CLASS"); MESITA-4657: back,
    // and Integrations moved inside Settings; MESITA-4709: gone again.
    // MESITA-4736: grouped by topic, two to a row. MESITA-4863: no Instagram.
    // MESITA-5083: Class hidden again; MESITA-5455: deleted.
    // MESITA-5223 (Pato, 2026-11-29): Profile · Instagram / Saved · Method /
    // Notifications · Tickets / Plan · Settings; no Share.
    // MESITA-5346 (Pato, 2026-11-30): Profile · Saved / Phone · Instagram /
    // Method · Notifications / Tickets · Plan / Settings.
    // MESITA-5748 (Pato, 2026-12-04, Genesis C2): Welcome, a cell of the
    // grid, first while its three-item list is open.
    expect(gridTitles()).toEqual([
      "Welcome",
      "Profile",
      "Liked",
      "Phone",
      "Instagram",
      "Method",
      "Notifications",
      "Tickets",
      "Plan",
      "Settings",
    ]);
    // No Soon cell since MESITA-3954 (MCP is a Soon row on Integrations);
    // HubTile has no Soon state since MESITA-6045, every cell opens a page.
    expect(existsSync(join(SHELL, "me", "settings", "integrations", "page.tsx"))).toBe(
      true,
    );
  });

  it("Welcome is a cell of the grid: first while open, last before Settings when done", () => {
    // Genesis C2 (MESITA-5748): "The box sits in the grid with the others,
    // never in the header." Done, it stays and moves to the end.
    const open = meHubGrid(false).map((c) => c.title);
    const done = meHubGrid(true).map((c) => c.title);
    expect(open).toHaveLength(9);
    expect(open[0]).toBe("Welcome");
    expect(done.at(-1)).toBe("Welcome");
    expect(done.slice(0, -1)).toEqual(open.slice(1));
    // The grid draws it, in the guest's order; the header never names it.
    const hub = readFileSync(join(SHELL, "me", "hub-tiles.tsx"), "utf8");
    expect(hub).toContain("meHubEntries(welcomeDone, partners).map(");
    expect(ME).toContain("welcomeDone={");
    expect(readFileSync(join(SHELL, "me", "IdentityBar.tsx"), "utf8")).not.toMatch(/welcome/i);
    // A live door: its page exists and reads the three facts' pages.
    expect(existsSync(join(SHELL, "me", "welcome", "page.tsx"))).toBe(true);
    const page = readFileSync(join(COMPONENTS, "me", "WelcomePage.tsx"), "utf8");
    expect(page).toContain("welcomeItems(profile)");
  });

  it("Partners is one row under Instagram's pair while the server says the program is on", () => {
    // Genesis I4 (MESITA-5790): "a new box in Me, next to Profile and
    // Instagram". Off (genesis_partners), Me is unchanged.
    const titles = (welcomeDone: boolean, partners: boolean) =>
      meHubEntries(welcomeDone, partners).map((e) => (e.shape === "row" ? `[${e.cell.title}]` : e.cell.title));
    expect(titles(false, false)).toEqual(gridTitles());
    expect(titles(true, false)).toEqual([...meHubGrid(true), ME_HUB_SETTINGS].map((c) => c.title));
    // On: a row across both columns after the pair that holds Instagram, so
    // every other row is a pair and no box sits alone at 375 px.
    expect(titles(false, true)).toEqual([
      "Welcome",
      "Profile",
      "Liked",
      "Phone",
      "Instagram",
      "Method",
      "[Partners]",
      "Notifications",
      "Tickets",
      "Plan",
      "Settings",
    ]);
    expect(titles(true, true)).toEqual([
      "Profile",
      "Liked",
      "Phone",
      "Instagram",
      "[Partners]",
      "Method",
      "Notifications",
      "Tickets",
      "Plan",
      "Welcome",
      "Settings",
    ]);
    for (const done of [false, true]) {
      const entries = meHubEntries(done, true);
      const at = entries.findIndex((e) => e.shape === "row");
      expect(at % 2, "cells before the row make whole pairs").toBe(0);
      expect((entries.length - at - 1) % 2, "cells after the row make whole pairs").toBe(0);
    }
    // The grid spans the row across both columns; the box is a live door.
    const hub = readFileSync(join(SHELL, "me", "hub-tiles.tsx"), "utf8");
    expect(hub).toContain("col-span-2");
    expect(ME_HUB_PARTNERS.href).toBe("/me/partners");
    expect(existsSync(join(SHELL, "me", "partners", "page.tsx"))).toBe(true);
    expect(ME).toContain("partners={partnersOn}");
  });

  it("holds no money door and no Second Stage door", () => {
    for (const gone of [
      "Wallet",
      "Orders",
      "Refunds",
      "Friends",
      "Diamond",
      // Cards is back as a live cell (MESITA-4698), not a money door: it
      // opens the saved ways to pay (/me/methods).
      "Metrics",
    ]) {
      expect(gridTitles(), gone).not.toContain(gone);
    }
  });

  it("Settings closes the grid and the page", () => {
    // The tail cell (MESITA-1642). Support moved into it (MESITA-2169).
    // Gift is a cell before it since MESITA-4670, never a row under it.
    expect(gridTitles().at(-1)).toBe("Settings");
    expect(gridTitles()).not.toContain("Support");
  });

  it("no cell is compact — every cell says what it holds", () => {
    // The four-up bought its width by dropping the summary line, which left
    // Activity as the only cells on Me that named a destination without
    // saying what was in it. A cell is an Icon, a title, a summary and an
    // href, and Plan's `soon` (MESITA-3855) and Share's `jump` (MESITA-3867)
    // — no `compact`.
    for (const cell of cells()) {
      expect(
        Object.keys(cell)
          .filter((k) => k !== "soon" && k !== "jump")
          .sort(),
        cell.title,
      ).toEqual(["Icon", "href", "summary", "title"]);
      expect(cell.summary.trim(), cell.title).not.toBe("");
    }
  });

  it("DestTile is ONE shape, with no second branch to drift", () => {
    const src = readFileSync(join(SHELL, "me", "profile-sections.tsx"), "utf8");
    // MESITA-1633's rule, now structural rather than a convention: there is
    // no `compact` prop and no `cols` prop, so there is no second layout for
    // a cell or a row to be rendered in.
    expect(src).not.toMatch(/compact\??:/);
    expect(src).not.toMatch(/cols\??:/);
    expect(src).not.toContain("grid-cols-4");
    // ...and no other inert branch: no `disabled`, `onClick` or `full` prop,
    // and no <button>. A cell is a Link, or Soon (Plan, MESITA-3855).
    for (const prop of ["disabled", "onClick", "full"]) {
      expect(src, prop).not.toMatch(new RegExp(`\\b${prop}\\??:`));
    }
    expect(src).not.toContain("<button");
  });

  // Pato, MESITA-2569: "those gray icons … have a 2010 app aesthetic". The
  // icon leads in one neutral ink chip; the faint corner outline is gone.
  // MESITA-3538 tried a colour icon per cell; Pato undid it the same day
  // (MESITA-3579: "keep the gray normal. too much colors").
  it("each cell leads with its icon in one neutral ink chip", () => {
    const src = readFileSync(join(SHELL, "me", "profile-sections.tsx"), "utf8");
    expect(src).toContain("data-dest-chip");
    // DEST_CHIP: one string for the chip and its loading box (MESITA-2701),
    // built on the box every Me row icon wears (MESITA-2983).
    expect(src).toContain('cn(ICON_CHIP_CLASS, "bg-muted text-foreground")');
    const rows = readFileSync(
      join(APP_DIR, "..", "components", "consumer", "me", "settings-rows.tsx"),
      "utf8",
    );
    expect(rows).toContain(
      '"flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"',
    );
    expect(src).toContain(
      'className={cn(DEST_CHIP, "relative")} aria-hidden data-dest-chip',
    );
    expect(src).not.toContain("opacity-[0.22]");
    expect(src).not.toMatch(/absolute right-2\.5 bottom-2/);
    expect(src).not.toMatch(/\btint\??:/);
  });

  it("the More drawer is gone from the codebase", () => {
    // It held exactly Gift and Share; with both on the page it held nothing,
    // and an empty drawer is worse than none.
    expect(ME).not.toContain("MoreModal");
    expect(existsSync(join(COMPONENTS, "me", "MoreModal.tsx"))).toBe(false);
  });

  it("sign out is in Settings, not in the page body", () => {
    // It was a button under the last card until MESITA-1634. Settings is
    // where the rest of the account controls are, and a stray sign-out on the
    // page is the kind of thing that quietly comes back in a refactor.
    expect(ME).not.toContain("SignOutButton");
    expect(
      readFileSync(join(COMPONENTS, "me", "SettingsModal.tsx"), "utf8"),
    ).toContain("SignOutButton");
  });

  it("Settings is the only door to terms and privacy", () => {
    // Legal moved into Settings with Support (MESITA-2169). One door:
    // the Support page is gone, and nothing else links the policy URLs.
    // Reading the URL CONSTANTS, not the words "terms"/"privacy".
    const dir = join(COMPONENTS, "me");
    const settings = readFileSync(join(dir, "SettingsModal.tsx"), "utf8");
    for (const url of ["MESITA_TERMS_URL", "MESITA_PRIVACY_URL"]) {
      expect(settings).toContain(url);
    }
    expect(existsSync(join(dir, "HelpModal.tsx"))).toBe(false);
    expect(existsSync(join(dir, "AboutModal.tsx"))).toBe(false);
    expect(existsSync(join(SHELL, "me", "help", "page.tsx"))).toBe(false);
  });

  it("the version has ONE source, and it is not a literal on the page", () => {
    // It was a hardcoded string in a <p> at the bottom of Me. Two typed
    // copies of a number that changes every release drift on release one.
    //
    // Comments STRIPPED first. The note explaining why the footer is gone
    // necessarily quotes it, so a raw scan fires on its own rationale and
    // the cheapest way to green it would be deleting the rationale.
    const settings = readFileSync(
      join(COMPONENTS, "me", "SettingsModal.tsx"),
      "utf8",
    );
    const code = (src: string) =>
      src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    // It renders once, on Settings (MESITA-2169 moved Support's copy here).
    // The import and the JSX both name APP_VERSION; the render line is one.
    expect(code(settings).match(/\{APP_VERSION\}/g)).toHaveLength(1);
    expect(code(settings)).not.toMatch(/v\d+\.\d+\.\d+/);
    expect(code(ME)).not.toMatch(/v\d+\.\d+\.\d+/);
  });
});

// ── T7 — a MOVED route keeps its redirect ───────────────────────────────────
//
// T4 walks nextConfig.redirects() and proves every destination resolves. It
// structurally cannot prove a redirect EXISTS: delete the entry and there is
// simply nothing left for it to check, so it passes.
//
// Every address below was live on mesita.ai, so every set of
// bookmarks is real. If an entry is ever dropped, this goes red instead of CI
// going green while those links 404.
describe("T7 — every former url still resolves after the move", () => {
  it.each([
    // Every old Reservations address lands on Me's page in one hop
    // (MESITA-3855; Activity's chip from MESITA-3688); Favorites' land on
    // Home, where Saved lives (MESITA-3723).
    ["/saved", "/me/saved"],
    ["/me/favorites", "/me/saved"],
    ["/saved/reservations", "/reservations/upcoming"],
    ["/saved/reservation/:id", "/reservation/:id"],
    ["/saved/place/:id", "/place/:id"],
  ])(
    "keeps the Saved-era redirect %s → %s (MESITA-1585)",
    async (source, destination) => {
      const redirects = await nextConfig.redirects!();
      // The plain rule, not a `has` one ahead of it.
      const entry = redirects.find((r) => r.source === source && !r.has);
      expect(entry, `${source} redirect was removed`).toBeDefined();
      expect(entry!.destination).toBe(destination);
    },
  );

  // Wallet shipped under every spelling below — standalone /credits, an
  // Activity section (/inbox/credits), a Pay section (/new-visit/wallet) and
  // its own tab (/wallet). Every spelling lands on /wallet, Pay's Wallet
  // half (MESITA-3698), in ONE hop — first
  // match, as Next fires it — and that is why this asserts the destination
  // rather than just the entry.
  it.each([
    ["/credits", "/wallet"],
    ["/inbox/credits", "/wallet"],
    ["/new-visit/wallet", "/wallet"],
    ["/new-visit/wallet/buy", "/wallet"],
    ["/new-visit/wallet/gift", "/wallet"],
    ["/new-visit/wallet/redeem", "/wallet"],
    ["/new-visit/wallet/balance/bal_1", "/wallet"],
  ])("keeps %s redirecting straight to %s", async (address, destination) => {
    const redirects = await nextConfig.redirects!();
    const hit = firstRedirect(redirects, address);
    expect(hit, `${address} redirect was removed`).toBeDefined();
    expect(hit!.destination).toBe(destination);
  });
});

// ── T9 — the money tree, and the Second Stage trees are gone ───────────────
//
// Pay and Wallet hold exactly these addresses (MESITA-3614: every money
// object under the tab that owns it): /pay/place/<placeId>, /pay/bill/<id>,
// /pay/receipt/<id>, /wallet/place/<placeId> and
// /wallet/gift/<token> (the words since MESITA-4013). The Second
// Stage route trees are deleted, not emptied. A change that grows either
// tab another child or brings a tree back has to edit these lines to do it,
// which is the review moment.
const childDirs = (dir: string) =>
  readdirSync(dir)
    .filter((e) => statSync(join(dir, e)).isDirectory())
    .sort();

describe("T9 — the money tree, and the Second Stage trees are gone", () => {
  it("(shell)/pay is gone: Pay lives at /wallet (MESITA-5443)", () => {
    expect(existsSync(join(SHELL, "pay"))).toBe(false);
  });

  it("(shell)/wallet holds Pay, its QR, the bill, the receipt, the Loyalty Cards, the gift link and Send, and nothing else", () => {
    const wallet = join(SHELL, "wallet");
    // Pay sits in its own group so its loading frame wraps it alone
    // (MESITA-4606).
    expect(existsSync(join(wallet, "(pay)", "page.tsx"))).toBe(true);
    expect(existsSync(join(wallet, "loading.tsx"))).toBe(false);
    expect(childDirs(wallet)).toEqual(["(pay)", "bill", "gift", "pay", "place", "receipt", "send"]);
    expect(childDirs(join(wallet, "bill"))).toEqual(["[billId]"]);
    expect(childDirs(join(wallet, "receipt"))).toEqual(["[paymentId]"]);
    expect(childDirs(join(wallet, "gift"))).toEqual(["[token]"]);
    expect(childDirs(join(wallet, "place"))).toEqual(["[placeId]"]);
    expect(existsSync(join(wallet, "place", "[placeId]", "send", "page.tsx"))).toBe(true);
    // Payment methods are a Me cell (MESITA-5443).
    expect(childDirs(join(SHELL, "me", "methods"))).toEqual(["[cardId]", "new"]);
  });

  // A redirect whose source matches a live money address shadows it: the
  // page never renders and every gate stays green.
  it.each([
    "/wallet",
    "/wallet/pay",
    "/wallet/bill/00000000-0000-4000-8000-000000000001",
    "/wallet/receipt/00000000-0000-4000-8000-000000000001",
    "/wallet/place/00000000-0000-4000-8000-000000000001",
    "/wallet/gift/abc",
    "/me/methods/new",
    "/wallet/send",
    "/wallet/place/00000000-0000-4000-8000-000000000001/send",
    // One segment under each tab that is a word, never an id: the bare-id
    // forward (MESITA-4013) must leave it alone.
    "/wallet/bill",
    "/wallet/receipt",
    "/wallet/place",
  ])("no redirect shadows %s", async (address) => {
    const redirects = await nextConfig.redirects!();
    expect(firstRedirect(redirects, address)).toBeUndefined();
  });

  // The addresses before MESITA-4013 still land, in one hop: a sent link, a
  // tab left open on an old build, and the voucher checkout's Stripe return
  // (/wallet/<placeId>?prepay=, built by _shared/wallet/vouchers.ts).
  it.each([
    ["/pay/tab/00000000-0000-4000-8000-000000000001", "/wallet/bill/:id"],
    ["/pay/00000000-0000-4000-8000-000000000001", "/wallet/pay?from=:placeId"],
    // Pages that only forwarded are rows (MESITA-5441); printed table QRs too.
    ["/pay/place/00000000-0000-4000-8000-000000000001", "/wallet/pay?from=:placeId"],
    ["/pay/pick", "/wallet/pay"],
    ["/wallet/buy", "/wallet?tab=prepay"],
    ["/pay?tab=00000000-0000-4000-8000-000000000001", "/wallet/bill/:id"],
    // Pay moved to /wallet (MESITA-5443): the Prepay sheet's address rides along.
    ["/pay?tab=prepay", "/wallet"],
    ["/pay/code", "/wallet/pay"],
    ["/wallet/methods", "/me/methods"],
    ["/me/integrations", "/me/settings/integrations"],
    ["/wallet/00000000-0000-4000-8000-000000000001", "/wallet/place/:placeId"],
    ["/place/open/ChIJ123", "/place/google/:gid"],
  ])("%s forwards to %s", async (address, destination) => {
    const redirects = await nextConfig.redirects!();
    expect(firstRedirect(redirects, address)?.destination).toBe(
      destination,
    );
  });

  // No bar tab is the source of a redirect either: /share was one for a day
  // (MESITA-3855 → MESITA-3867), and a redirect from a live tab hides it while
  // every gate stays green.
  it.each(
    Object.values(ROUTE_MAP)
      .filter((r) => r.kind === "tab")
      .map((r) => r.pattern),
  )("no redirect shadows the tab %s", async (address) => {
    const redirects = await nextConfig.redirects!();
    expect(firstRedirect(redirects, address)).toBeUndefined();
  });

  it("no Second Stage route tree exists", () => {
    for (const rel of [
      ["(shell)", "(visit)"],
      ["(shell)", "new-visit"],
      // NOT ["(shell)", "wallet"]: the Buy · Gift · Redeem tab stays gone, but
      // /wallet is the balances page and the bar's tab (MESITA-3295).
      ["(shell)", "visit"],
      ["(shell)", "order"],
      // NOT ["(shell)", "share"]: Share's page is live again (MESITA-3867).
      ["(shell)", "me", "diamond"],
      ["(shell)", "me", "settings", "metrics"],
      ["gift"],
    ]) {
      expect(existsSync(join(APP_DIR, ...rel)), rel.join("/")).toBe(false);
    }
  });

  // /pay is the live page every Second Stage spelling lands on. A redirect
  // whose SOURCE is a live route shadows it — the page never renders and
  // every gate stays green.
  it("keeps /pay itself out of the redirect table", async () => {
    const redirects = await nextConfig.redirects!();
    expect(
      redirects.find((r) => r.source === hrefTo("pay") && !r.has),
    ).toBeUndefined();
    expect(
      firstRedirect(redirects, hrefTo("pay")),
    ).toBeUndefined();
  });
});

// ─── THE ROUTE MAP (MESITA-3646) ───────────────────────────────────────────
// ROUTE_MAP is the one statement of every shell screen: its tab, how it
// opens, whether the bar shows, where Back lands cold. These hold it to the
// route tree on disk, so a screen added without a row (no loading frame, no
// lit tab, outside the edge wall) or a row left behind fails here.
describe("the route map", () => {
  const ids = Object.keys(ROUTE_MAP) as RouteId[];
  const toPattern = (url: string) => url.replace(/\[([^\]]+)\]/g, ":$1");
  const sameShape = (a: string, b: string) =>
    a
      .split("/")
      .map((x) => (x.startsWith(":") ? ":" : x))
      .join("/") ===
    b
      .split("/")
      .map((x) => (x.startsWith(":") ? ":" : x))
      .join("/");
  const shellPages = allPages()
    .filter((p) => p.startsWith("(shell)/") && !p.includes("@modal"))
    .map((p) => toPattern(pageUrl(p)))
    // The /me/<old box> catch-all only forwards to the hub.
    .filter((u) => u !== "/me/:tab");

  it("has a row for every shell page, and a page for every row", () => {
    for (const url of shellPages) {
      expect(
        ids.some((id) => sameShape(ROUTE_MAP[id].pattern, url)),
        url,
      ).toBe(true);
    }
    for (const id of ids) {
      expect(
        shellPages.some((u) => sameShape(ROUTE_MAP[id].pattern, u)),
        id,
      ).toBe(true);
    }
  });

  it("names a live row as every parent", () => {
    for (const id of ids) {
      const parent = ROUTE_MAP[id].parent;
      if (parent !== null) expect(ids, id).toContain(parent);
    }
  });

  it("gives every panel an @modal intercept, and nothing else one", () => {
    const intercepts = allPages()
      .filter((p) => p.includes("@modal/(.)"))
      .map((p) => toPattern(pageUrl(p.replace("(.)", ""))));
    for (const id of ids) {
      const kind = ROUTE_MAP[id].kind;
      const has = intercepts.some((u) => sameShape(ROUTE_MAP[id].pattern, u));
      expect(has, id).toBe(kind === "panel");
    }
  });

  it("finds each row from its own address, a fixed segment beating a param", () => {
    const sample = (pattern: string) => pattern.replace(/:[a-zA-Z]+/g, "x1");
    for (const id of ids)
      expect(routeFor(sample(ROUTE_MAP[id].pattern)), id).toBe(id);
    expect(routeFor("/place/google/g1")).toBe("placeGoogle");
    expect(routeFor("/place/p1/reserve")).toBe("placeReserve");
    expect(routeFor("/place/p1/contact")).toBe("placeContact");
    expect(routeFor("/place/p1/report")).toBe("placeReport");
    expect(routeFor("/place/p1/upgrade")).toBe("placeUpgrade");
    expect(routeFor("/place/p1/menu/0")).toBe("placeMenu");
    expect(routeFor("/wallet/bill/t1")).toBe("payBill");
    expect(routeFor("/wallet/pay")).toBe("payCode");
    expect(routeFor("/wallet/gift/t1")).toBe("walletGift");
    expect(routeFor("/me/old-box")).toBeNull();
    expect(tabFor("/me/old-box")).toBe("me");
  });

  it("walls every row at the edge but the anonymous ones and Sign (MESITA-4246)", () => {
    for (const id of ids) {
      const path = ROUTE_MAP[id].pattern.replace(/:[a-zA-Z]+/g, "x1");
      const open = isOpenToAnonymous(path);
      expect(shouldGate(path), id).toBe(!open);
      // The kill switch walls them again; Sign stays reachable.
      if (open && id !== "sign") expect(shouldGate(path, false), id).toBe(true);
    }
    // Flag off, Sign still open: else a signed-out visitor loops /sign -> /sign?next=%2Fsign.
    expect(shouldGate("/sign", false)).toBe(false);
  });

  it("lands a cold Back on the parent, with the parent's params filled", () => {
    expect(parentHref("/place/p1/reserve")).toBe("/place/p1");
    expect(parentHref("/place/p1/menu/0")).toBe("/place/p1");
    expect(parentHref("/reservation/r1")).toBe("/reservations/upcoming");
    expect(parentHref("/me/tickets/visits/t1")).toBe("/me/tickets/visits");
    // Plan and Instagram are Me cells: a cold Back lands on Me.
    expect(parentHref("/me/plan")).toBe("/me");
    expect(parentHref("/me/instagram")).toBe("/me");
    expect(parentHref("/me/settings/contact")).toBe("/me/settings");
    expect(parentHref("/wallet/receipt/x")).toBe("/wallet");
    expect(parentHref("/wallet/w1")).toBe("/wallet");
    expect(parentHref("/me/methods/c1")).toBe("/me/methods");
  });
});
