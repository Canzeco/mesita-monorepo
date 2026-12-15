import assert from "node:assert/strict";
import test from "node:test";
import { confirmedLink, sameOfficialUrl, validateLink } from "./links-fields.ts";
import { hitsFromFirecrawl, rateLimitWaitMs } from "./links-firecrawl.ts";
import { brandFromWebsite, candidateLine, ownSiteAmong, poolFromHits, searchQueries } from "./links-pool.ts";
import { resolverBackground } from "./links-resolver.ts";
import { discoverLinks } from "./links.ts";

test("a channel URL is kept and the wrong shape is dropped", () => {
  assert.equal(validateLink("instagram_url", "https://www.instagram.com/pujol/"), "https://www.instagram.com/pujol");
  assert.equal(validateLink("instagram_url", "https://www.instagram.com/p/Cabc123/"), null);
  assert.equal(validateLink("website_url", "https://www.tripadvisor.com/pujol"), null);
  assert.equal(
    validateLink("opentable_url", "https://www.opentable.com/r/pujol-mexico-city"),
    "https://www.opentable.com/r/pujol-mexico-city",
  );
  assert.equal(validateLink("opentable_url", "https://www.opentable.com/pujol"), null);
  assert.equal(validateLink("uber_eats_url", "https://www.ubereats.com/mx/store/pujol/abc"), "https://www.ubereats.com/mx/store/pujol/abc");
  assert.equal(validateLink("uber_eats_url", "https://www.ubereats.com/mx/category/food"), null);
});

test("the pool is shape-valid and de-duplicated", () => {
  assert.deepEqual(poolFromHits("website_url", [
    { url: "https://www.pujol.com.mx/menu" },
    { url: "https://pujol.com.mx/menu?utm=1" },
    { url: "https://www.instagram.com/pujol" },
  ]).map((item) => item.url), ["https://www.pujol.com.mx/menu"]);
  assert.equal(validateLink("uber_eats_url", "https://www.ubereats.com/mx/store/pujol/abc?srsltid=x"), "https://www.ubereats.com/mx/store/pujol/abc");
});

test("a post gives the account in its URL, and says so; text never becomes a URL", () => {
  const [page] = poolFromHits("facebook_url", [
    { url: "https://www.facebook.com/SomeNewsPage/posts/123", title: "Strana | Facebook" },
  ]);
  assert.equal(page.url, "https://www.facebook.com/SomeNewsPage");
  assert.match(candidateLine(page), /the account behind a post/);
  const [profile] = poolFromHits("facebook_url", [
    { url: "https://www.facebook.com/Strana/posts/123", title: "A post" },
    { url: "https://www.facebook.com/Strana", title: "Strana | San Pedro" },
  ]);
  assert.equal(candidateLine(profile), '- https://www.facebook.com/Strana — "Strana | San Pedro"');
  assert.deepEqual(poolFromHits("instagram_url", [{ url: "https://www.instagram.com/p/abc", title: "Foo (@foo) • Instagram reel" }]), []);
  assert.deepEqual(poolFromHits("instagram_url", [{ url: "https://www.instagram.com/popular/tacos" }]), []);
});

test("Perplexity cannot introduce a URL Firecrawl did not return", () => {
  const pool = ["https://www.instagram.com/pujol"];
  assert.equal(confirmedLink("instagram_url", pool, "https://instagram.com/pujol/"), "https://www.instagram.com/pujol");
  assert.equal(confirmedLink("instagram_url", pool, "https://www.instagram.com/someone-else"), null);
  assert.equal(confirmedLink("instagram_url", pool, null), null);
  assert.equal(confirmedLink("website_url", ["https://www.pujol.com.mx/"], "https://pujol.com.mx"), "https://www.pujol.com.mx/");
});

test("Firecrawl v2 web hits and a flat data array both yield URLs", () => {
  const urls = (payload: unknown) => hitsFromFirecrawl(payload).map((hit) => hit.url);
  assert.deepEqual(urls({ data: { web: [{ url: "https://a.example" }], news: [{ url: "https://b.example" }] } }), [
    "https://a.example",
    "https://b.example",
  ]);
  assert.deepEqual(urls({ data: [{ url: "https://c.example" }] }), ["https://c.example"]);
});

test("a sourced link is kept and an invented one is dropped", async () => {
  const searches: { query: string; limit: number }[] = [];
  let judged: { preset?: string; instructions?: string; input?: string; max_steps?: number } = {};
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      query?: string;
      limit?: number;
      preset?: string;
      instructions?: string;
      input?: string;
      max_steps?: number;
    };
    if (url.includes("firecrawl")) {
      const query = body.query ?? "";
      searches.push({ query, limit: body.limit ?? 0 });
      const hits = query.includes("instagram")
        ? [{ url: "https://www.instagram.com/pujol/" }, { url: "https://www.instagram.com/p/Cabc/" }]
        : query.includes("website")
        ? [{ url: "https://www.pujol.com.mx/menu" }, { url: "https://www.tripadvisor.com/Restaurant" }]
        : [];
      return Response.json({ data: { web: hits } });
    }
    judged = body;
    return Response.json({
      output: [{
        type: "message",
        content: [{
          text: JSON.stringify({
            website_url: "https://pujol.com.mx/menu?utm=1",
            instagram_url: "https://www.instagram.com/not-this-place",
            facebook_url: null,
            opentable_url: null,
            uber_eats_url: null,
          }),
        }],
      }],
    });
  };

  const found = (await discoverLinks({
    name: "Pujol",
    city: "Mexico City",
    counts: { website_url: 5, instagram_url: 7, facebook_url: 3, opentable_url: 3, uber_eats_url: 3 },
    preset: "pro-search",
    instructions: "Never fabricate a URL.",
    firecrawlKey: "fc",
    perplexityKey: "px",
    fetchImpl,
  })).links;
  assert.equal(found.website_url, "https://www.pujol.com.mx/menu");
  assert.equal(found.instagram_url, undefined);
  // One search per source; no website, so no brand query.
  assert.equal(searches.filter((search) => search.query.includes("instagram")).length, 1);
  assert.equal(searches.find((search) => search.query.includes("instagram"))?.limit, 7);
  assert.equal(judged.preset, "pro-search");
  assert.equal(judged.max_steps, 10);
  assert.match(judged.instructions ?? "", /Never fabricate a URL/);
  assert.match(judged.input ?? "", /https:\/\/www\.pujol\.com\.mx\/menu/);
});

test("a count of zero does not search that source", async () => {
  const queries: string[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? "{}")) as { query?: string };
    if (url.includes("firecrawl")) {
      queries.push(body.query ?? "");
      return Response.json({ data: { web: [{ url: "https://www.pujol.com.mx/" }] } });
    }
    return Response.json({
      output: [{
        type: "message",
        content: [{ text: JSON.stringify({ website_url: "https://www.pujol.com.mx/" }) }],
      }],
    });
  };
  const found = (await discoverLinks({
    name: "Pujol",
    city: "Mexico City",
    counts: { website_url: 5, instagram_url: 0, facebook_url: 0, opentable_url: 0, uber_eats_url: 0 },
    firecrawlKey: "fc",
    perplexityKey: "px",
    fetchImpl,
  })).links;
  assert.equal(found.website_url, "https://www.pujol.com.mx/");
  assert.equal(queries.length, 1);
  assert.equal(queries[0]?.includes("instagram"), false);
});

test("only the Resolver's answer selects: a citation is never a pick, and an unreadable answer saves nothing", async () => {
  const search: typeof fetch = async () => Response.json({
    data: { web: [{ url: "https://www.pujol.com.mx/menu" }, { url: "https://www.instagram.com/pujol" }] },
  });
  const run = (text: string) => discoverLinks({
    name: "Pujol",
    city: "Mexico City",
    firecrawlKey: "fc",
    perplexityKey: "px",
    fetchImpl: (async (url, init) => String(url).includes("firecrawl") ? search(url, init) : Response.json({
      output: [{ type: "message", content: [{ text, annotations: [{ url: "https://pujol.com.mx/menu" }] }] }],
    })) as typeof fetch,
  });
  const allNull = await run(JSON.stringify({ website_url: null, instagram_url: null, facebook_url: null, opentable_url: null, uber_eats_url: null }));
  assert.deepEqual(allNull.links, {});
  assert.equal(allNull.report.state, "completed");
  const unreadable = await run("I could not decide.");
  assert.deepEqual(unreadable.links, {});
  assert.equal(unreadable.report.state, "failed");
});

test("a link with a count of 0 is not searched", async () => {
  const queries: string[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? "{}")) as { query?: string };
    if (url.includes("firecrawl")) {
      queries.push(body.query ?? "");
      return Response.json({ data: { web: [] } });
    }
    throw new Error("Perplexity should not run when every pool is empty");
  };
  const found = (await discoverLinks({
    name: "Pujol",
    city: "Mexico City",
    counts: { website_url: 0, instagram_url: 3, facebook_url: 0, opentable_url: 0, uber_eats_url: 0 },
    firecrawlKey: "fc",
    perplexityKey: "px",
    fetchImpl,
  })).links;
  assert.deepEqual(found, {});
  assert.equal(queries.some((query) => query.includes("official website")), false);
  assert.equal(queries.some((query) => query.includes("instagram")), true);
});

test("missing vendor keys write no links and make no request", async () => {
  const found = (await discoverLinks({
    name: "Pujol",
    city: null,
    fetchImpl: async () => {
      throw new Error("network");
    },
  })).links;
  assert.deepEqual(found, {});
});

test("the Scout's read reaches the Resolver as background, in the console's words", async () => {
  let judgedInput = "";
  const fetchImpl: typeof fetch = async (input, init) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { input?: string };
    if (String(input).includes("firecrawl")) {
      return Response.json({ data: { web: [{ url: "https://www.instagram.com/pujol" }] } });
    }
    judgedInput = body.input ?? "";
    return Response.json({
      output: [{ type: "message", content: [{ text: JSON.stringify({ instagram_url: "https://www.instagram.com/pujol" }) }] }],
    });
  };
  const out = await discoverLinks({
    name: "Pujol",
    city: "Mexico City",
    counts: { website_url: 0, instagram_url: 7, facebook_url: 0, opentable_url: 0, uber_eats_url: 0 },
    context: "A tasting-menu landmark in Polanco.",
    firecrawlKey: "fc",
    perplexityKey: "px",
    fetchImpl,
  });
  assert.equal(out.links.instagram_url, "https://www.instagram.com/pujol");
  assert.equal(out.report.state, "completed");
  assert.ok(judgedInput.includes(resolverBackground("A tasting-menu landmark in Polanco.")));
  assert.equal(resolverBackground("  "), "");
});

test("Links reports absence as a result and a silent vendor as a failure", async () => {
  const empty = await discoverLinks({
    name: "Pujol",
    city: null,
    firecrawlKey: "fc",
    perplexityKey: "px",
    fetchImpl: async () => Response.json({ data: { web: [] } }),
  });
  assert.equal(empty.report.state, "completed");

  const firecrawlDown = await discoverLinks({
    name: "Pujol",
    city: null,
    firecrawlKey: "fc",
    perplexityKey: "px",
    fetchImpl: async () => new Response("down", { status: 500 }),
  });
  assert.equal(firecrawlDown.report.state, "failed");

  const resolverDown = await discoverLinks({
    name: "Pujol",
    city: null,
    firecrawlKey: "fc",
    perplexityKey: "px",
    fetchImpl: async (input) =>
      String(input).includes("firecrawl")
        ? Response.json({ data: { web: [{ url: "https://www.pujol.com.mx/" }] } })
        : new Response("busy", { status: 503 }),
  });
  assert.equal(resolverDown.report.state, "failed");

  const known = await discoverLinks({
    name: "Pujol",
    city: null,
    counts: { website_url: 0, instagram_url: 0, facebook_url: 0, opentable_url: 0, uber_eats_url: 0 },
  });
  assert.equal(known.report.state, "completed");

  const noKeys = await discoverLinks({ name: "Pujol", city: null });
  assert.equal(noKeys.report.state, "failed");
});

// MESITA-2969: a Starbucks kiosk on a campus has no Instagram of its own.
test("a chain branch's brand comes from the website host its name carries", () => {
  assert.equal(brandFromWebsite("Starbucks Biblioteca ITESM MTY II", "https://www.starbucks.com.mx/"), "starbucks");
  assert.equal(brandFromWebsite("Café Tacvba Centro", "https://cafetacvba.com.mx"), "cafetacvba");
  assert.equal(brandFromWebsite("Pujol", "https://pujol.com.mx"), null);
  assert.equal(brandFromWebsite("Strana", "https://grupoanderson.com"), null);
  assert.equal(brandFromWebsite("Starbucks", null), null);
  assert.deepEqual(searchQueries("instagram_url", "Starbucks Biblioteca ITESM MTY II", "Monterrey", "starbucks"), [
    "Starbucks Biblioteca ITESM MTY II Monterrey instagram",
    "starbucks Monterrey instagram",
  ]);
  assert.deepEqual(searchQueries("website_url", "Starbucks Biblioteca ITESM MTY II", "Monterrey", "starbucks"), [
    "Starbucks Biblioteca ITESM MTY II Monterrey official website",
  ]);
  assert.deepEqual(searchQueries("facebook_url", "Taquería Orinoco ( TEC )", "Monterrey", null), [
    "Taquería Orinoco Monterrey site:facebook.com",
  ]);
});

test("the brand account found by the brand search reaches the Resolver and is kept", async () => {
  let input = "";
  const fetchImpl: typeof fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { query?: string; input?: string };
    if (String(url).includes("firecrawl")) {
      const hits = body.query === "starbucks Monterrey instagram"
        ? [{ url: "https://www.instagram.com/starbucksmex/" }]
        : [];
      return Response.json({ data: { web: hits } });
    }
    input = body.input ?? "";
    return Response.json({
      output: [{ type: "message", content: [{ text: JSON.stringify({ instagram_url: "https://www.instagram.com/starbucksmex" }) }] }],
    });
  };
  const found = (await discoverLinks({
    name: "Starbucks Biblioteca ITESM MTY II",
    city: "Monterrey",
    google: { website_url: "https://www.starbucks.com.mx/" },
    counts: { website_url: 0, instagram_url: 7, facebook_url: 0, opentable_url: 0, uber_eats_url: 0 },
    firecrawlKey: "fc",
    perplexityKey: "px",
    fetchImpl,
  })).links;
  assert.equal(found.instagram_url, "https://www.instagram.com/starbucksmex");
  assert.match(input, /location of the "starbucks" brand/);
});

function resolverStub(answer: Record<string, unknown>, seen: { input: string; bodies: Record<string, unknown>[]; scraped: string[] }, site: string[] = []) {
  const fetchImpl: typeof fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    if (String(url).endsWith("/v2/scrape")) {
      seen.scraped.push(String(body.url));
      return Response.json({ data: { links: site } });
    }
    if (String(url).includes("firecrawl")) {
      seen.bodies.push(body);
      return Response.json({ data: { web: [] } });
    }
    seen.input = String(body.input ?? "");
    return Response.json({ output: [{ type: "message", content: [{ text: JSON.stringify(answer) }] }] });
  };
  return fetchImpl;
}

const SOCIAL_ONLY = { website_url: 0, instagram_url: 7, facebook_url: 3, opentable_url: 0, uber_eats_url: 0 };

test("the place's own website is read, its links reach the Resolver marked, and only a pick is kept", async () => {
  const seen = { input: "", bodies: [] as Record<string, unknown>[], scraped: [] as string[] };
  const out = await discoverLinks({
    name: "Strana",
    city: "Puerto Vallarta",
    country: "MX",
    category: "night_club",
    google: { website_url: "https://grupoalme.mx/strana" },
    counts: SOCIAL_ONLY,
    firecrawlKey: "fc",
    perplexityKey: "px",
    fetchImpl: resolverStub(
      { instagram_url: "https://www.instagram.com/stranavallarta_oficial", facebook_url: null },
      seen,
      ["https://www.instagram.com/stranavallarta_oficial/", "https://www.instagram.com/grupoalme/", "https://www.facebook.com/StranaPV/"],
    ),
  });
  assert.deepEqual(seen.scraped, ["https://grupoalme.mx/strana"]);
  assert.match(seen.input, /stranavallarta_oficial \[linked from the website Google lists, https:\/\/grupoalme\.mx\/strana\]/);
  assert.match(seen.input, /category: night_club/);
  assert.deepEqual(out.links, { instagram_url: "https://www.instagram.com/stranavallarta_oficial" });
  assert.ok(seen.bodies.every((body) => body.country === "MX"));
});

test("Google's link is context, never a candidate: Perplexity cannot pick it unless Firecrawl found it", async () => {
  let input = "";
  const fetchImpl: typeof fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    if (String(url).endsWith("/v2/scrape")) return Response.json({ data: { links: [] } });
    if (String(url).includes("firecrawl")) {
      return Response.json({ data: { web: String(body.query).includes("official") ? [{ url: "https://news.example/pujol" }] : [] } });
    }
    input = String(body.input ?? "");
    return Response.json({ output: [{ type: "message", content: [{ text: JSON.stringify({ website_url: "https://pujol.com.mx" }) }] }] });
  };
  const out = await discoverLinks({
    name: "Pujol",
    city: "Mexico City",
    google: { website_url: "https://pujol.com.mx" },
    counts: { website_url: 5, instagram_url: 0, facebook_url: 0, opentable_url: 0, uber_eats_url: 0 },
    firecrawlKey: "fc",
    perplexityKey: "px",
    fetchImpl,
  });
  assert.match(input, /Google already lists these[^\n]*\n- website_url: https:\/\/pujol\.com\.mx/);
  assert.doesNotMatch(input.split("Candidate URLs")[1], /pujol\.com\.mx/);
  assert.deepEqual(out.links, {});
});

test("running out of Firecrawl credits stops at the first refusal and says so", async () => {
  let calls = 0;
  const fetchImpl: typeof fetch = async () => {
    calls++;
    return Response.json({ code: "insufficient_credits" }, { status: 402 });
  };
  const out = await discoverLinks({
    name: "Pujol",
    city: "Mexico City",
    google: { website_url: "https://pujol.com.mx" },
    firecrawlKey: "fc",
    perplexityKey: "px",
    fetchImpl,
  });
  assert.equal(calls, 1);
  assert.equal(out.report.state, "failed");
  assert.match(out.report.detail ?? "", /out of credits/);
});

test("a link on the website keeps what a search said about it, and a site found by search is marked as such", async () => {
  let input = "";
  const fetchImpl: typeof fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { query?: string; input?: string };
    if (String(url).endsWith("/v2/scrape")) return Response.json({ data: { links: ["https://www.facebook.com/Orinoco/"] } });
    if (String(url).includes("firecrawl")) {
      const web = body.query?.includes("official website")
        ? [{ url: "https://orinoco.mx/" }]
        : body.query?.includes("site:facebook.com")
        ? [{ url: "https://www.facebook.com/Orinoco", title: "Orinoco | Monterrey" }]
        : [];
      return Response.json({ data: { web } });
    }
    input = body.input ?? "";
    return Response.json({ output: [{ type: "message", content: [{ text: "{}" }] }] });
  };
  await discoverLinks({
    name: "Orinoco",
    city: "Monterrey",
    counts: { website_url: 5, instagram_url: 0, facebook_url: 3, opentable_url: 0, uber_eats_url: 0 },
    firecrawlKey: "fc",
    perplexityKey: "px",
    fetchImpl,
  });
  assert.match(input, /facebook\.com\/Orinoco \[linked from https:\/\/orinoco\.mx\/, a search result\] — "Orinoco \| Monterrey"/);
});

test("with no website from Google, only a host carrying the name is read", () => {
  const pool = poolFromHits("website_url", [{ url: "https://news.example/tacos" }, { url: "https://www.orinoco.mx/" }]);
  assert.equal(ownSiteAmong("Taquería Orinoco", pool), "https://www.orinoco.mx/");
  assert.equal(ownSiteAmong("Pujol", pool), null);
});

test("a generic word of the name does not make a host the place's own", () => {
  const pool = poolFromHits("website_url", [{ url: "https://www.tacosdelrey.com/" }, { url: "https://orinoco.mx/" }]);
  assert.equal(ownSiteAmong("Tacos Cafe Restaurante", pool), null);
  assert.equal(ownSiteAmong("Tacos Orinoco", pool), "https://orinoco.mx/");
});

test("two Facebook profile.php ids are two pages", () => {
  assert.equal(sameOfficialUrl("https://facebook.com/profile.php?id=1", "https://www.facebook.com/profile.php?id=2"), false);
  assert.equal(sameOfficialUrl("https://facebook.com/profile.php?id=1&ref=x", "https://www.facebook.com/profile.php?id=1"), true);
});

test("a rate-limited search waits as long as Firecrawl says and still lands in the pool", async () => {
  assert.ok(rateLimitWaitMs("please retry after 5s, resets at") >= 6000);
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = ((fn: () => void, ms?: number) => realSetTimeout(fn, Math.min(ms ?? 0, 1))) as typeof setTimeout;
  try {
    let refusals = 3;
    const fetchImpl: typeof fetch = async (url) => {
      if (String(url).includes("/v2/search")) {
        if (refusals-- > 0) return Response.json({ error: "please retry after 5s" }, { status: 429 });
        return Response.json({ data: { web: [{ url: "https://www.instagram.com/pujol" }] } });
      }
      return Response.json({ output: [{ type: "message", content: [{ text: JSON.stringify({ instagram_url: "https://www.instagram.com/pujol" }) }] }] });
    };
    const out = await discoverLinks({
      name: "Pujol",
      city: "Mexico City",
        counts: { website_url: 0, instagram_url: 7, facebook_url: 0, opentable_url: 0, uber_eats_url: 0 },
      firecrawlKey: "fc",
      perplexityKey: "px",
      fetchImpl,
    });
    assert.equal(out.links.instagram_url, "https://www.instagram.com/pujol");
    assert.doesNotMatch(out.report.detail ?? "", /never answered/);
  } finally {
    globalThis.setTimeout = realSetTimeout;
  }
});

test("a search that never answers says so on a completed step", async () => {
  const fetchImpl: typeof fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { query?: string };
    if (String(url).endsWith("/v2/scrape")) return Response.json({ data: { links: [] } });
    if (String(url).includes("/v2/search")) {
      return String(body.query).startsWith("starbucks ")
        ? Response.json({ error: "down" }, { status: 500 })
        : Response.json({ data: { web: [{ url: "https://www.instagram.com/starbucksmex" }] } });
    }
    return Response.json({ output: [{ type: "message", content: [{ text: JSON.stringify({ instagram_url: "https://www.instagram.com/starbucksmex" }) }] }] });
  };
  const out = await discoverLinks({
    name: "Starbucks Polanco",
    city: "Mexico City",
    google: { website_url: "https://www.starbucks.com.mx/" },
    counts: { website_url: 0, instagram_url: 7, facebook_url: 0, opentable_url: 0, uber_eats_url: 0 },
    firecrawlKey: "fc",
    perplexityKey: "px",
    fetchImpl,
  });
  assert.equal(out.report.state, "completed");
  assert.match(out.report.detail ?? "", /1 search\(es\) never answered/);
});
