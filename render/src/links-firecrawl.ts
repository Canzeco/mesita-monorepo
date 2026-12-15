// Firecrawl's v2 API for the links step: Search, Scrape of a site's links, the
// credit balance a batch checks between waves, and the 429 wait.

import { charge, firecrawlCredits, FIRECRAWL_USD_PER_CREDIT } from "./cost.ts";
import { type Hit } from "./links-pool.ts";
import { errorMessage } from "./run-log.ts";

export type FetchImpl = typeof fetch;

/** The links on one page of the place's site, read with Firecrawl Scrape. Any
 *  failure is no links. */
export async function firecrawlSiteLinks(fetchImpl: FetchImpl, apiKey: string, url: string): Promise<string[]> {
  return await firecrawlPost<string[]>(fetchImpl, apiKey, {
    endpoint: "scrape",
    // Social links live in the footer, which onlyMainContent would drop.
    body: { url, formats: ["links"], onlyMainContent: false, timeout: 25000 },
    timeoutMs: 30000,
    onAnswer: async (res) => {
      if (!res.ok) {
        console.error(`[links] firecrawl scrape ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
        return [];
      }
      const payload = await res.json() as { data?: { links?: unknown; metadata?: { creditsUsed?: unknown } } };
      const used = payload.data?.metadata?.creditsUsed;
      const credits = typeof used === "number" && used >= 0 ? used : 1;
      charge("firecrawl", credits * FIRECRAWL_USD_PER_CREDIT, `scrape ${credits} credits`);
      const links = payload.data?.links;
      return Array.isArray(links) ? links.filter((link): link is string => typeof link === "string") : [];
    },
    onThrow: (why) => {
      console.error(`[links] firecrawl scrape ${why}`);
      return [];
    },
  });
}

/** Firecrawl credits that must remain before a batch starts another wave. The
 *  twin of FIRECRAWL_FLOOR in supabase _shared/enrich/enrich-start.ts, which
 *  gates the start: a place costs about 11 credits, 15 for a chain branch. */
export const FIRECRAWL_FLOOR = 100;

/** Firecrawl's remaining credits, or null when the key is missing, the read
 *  fails or takes over 10 s, or the answer has none. The same read the start
 *  gate makes. */
export async function firecrawlRemainingCredits(
  apiKey: string | undefined,
  fetchImpl: FetchImpl = fetch,
): Promise<number | null> {
  const key = apiKey?.trim() ?? "";
  if (!key) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetchImpl("https://api.firecrawl.dev/v2/team/credit-usage", {
      headers: { Authorization: `Bearer ${key}` },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const body = await res.json() as { data?: Record<string, unknown> };
    const n = body?.data?.remainingCredits ?? body?.data?.remaining_credits;
    return typeof n === "number" && Number.isFinite(n) ? n : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// A minute's window with two places running: a few waits always clear it.
const RATE_LIMIT_ATTEMPTS = 6;

/** How long to wait after a 429: Firecrawl says "please retry after 5s" (10 s
 *  when it does not), plus a second and jitter that keeps two places from
 *  waking in the same instant. */
export function rateLimitWaitMs(body: string): number {
  const seconds = Number(/retry after (\d+)\s*s/i.exec(body)?.[1] ?? 10);
  return (seconds + 1) * 1000 + Math.floor(Math.random() * 1000);
}

type SearchRun = { hits: Hit[]; ok: boolean; noCredits?: boolean };

/** One Firecrawl Search in the place's country. A 402 (no credits) is flagged so
 *  the caller stops searching; any other failure is no hits. */
export async function firecrawlSearch(
  fetchImpl: FetchImpl,
  apiKey: string,
  query: string,
  limit: number,
  country: string | null,
): Promise<SearchRun> {
  return await firecrawlPost<SearchRun>(fetchImpl, apiKey, {
    endpoint: "search",
    body: { query, limit, sources: [{ type: "web" }], ...(country ? { country } : {}) },
    timeoutMs: 20000,
    onAnswer: async (res) => {
      if (!res.ok) {
        const body = (await res.text().catch(() => "")).slice(0, 200);
        console.error(`[links] firecrawl ${res.status} ${body}`);
        return { hits: [], ok: false, noCredits: res.status === 402 };
      }
      const payload = await res.json();
      const credits = firecrawlCredits(payload, limit);
      charge("firecrawl", credits * FIRECRAWL_USD_PER_CREDIT, `search ${credits} credits`);
      return { hits: hitsFromFirecrawl(payload), ok: true };
    },
    onThrow: (why) => {
      console.error(`[links] firecrawl ${why}`);
      return { hits: [], ok: false };
    },
  });
}

/** One POST to Firecrawl's v2 API. A 429 waits as long as Firecrawl asks and
 *  retries, up to RATE_LIMIT_ATTEMPTS; the last answer, 429 or not, goes to
 *  `onAnswer`. Each attempt has its own deadline, which also covers reading the
 *  body in `onAnswer`. A throw (network, timeout, unreadable body) goes to
 *  `onThrow` with why. */
async function firecrawlPost<T>(
  fetchImpl: FetchImpl,
  apiKey: string,
  call: {
    endpoint: "search" | "scrape";
    body: Record<string, unknown>;
    timeoutMs: number;
    onAnswer: (res: Response) => Promise<T>;
    onThrow: (why: string) => T;
  },
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), call.timeoutMs);
    try {
      const res = await fetchImpl(`https://api.firecrawl.dev/v2/${call.endpoint}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(call.body),
        signal: ctrl.signal,
      });
      if (res.status === 429 && attempt < RATE_LIMIT_ATTEMPTS - 1) {
        await delay(rateLimitWaitMs(await res.text().catch(() => "")));
        continue;
      }
      return await call.onAnswer(res);
    } catch (err) {
      return call.onThrow(ctrl.signal.aborted ? `timeout after ${call.timeoutMs}ms` : errorMessage(err).slice(0, 200));
    } finally {
      clearTimeout(timer);
    }
  }
}

/** The rows of a Firecrawl Search answer, in any of its shapes (`data` as a
 *  list or split by source, or `results`), as hits with a URL. */
export function hitsFromFirecrawl(payload: unknown): Hit[] {
  const data = payload && typeof payload === "object" ? (payload as { data?: unknown; results?: unknown }).data : undefined;
  const results = payload && typeof payload === "object" ? (payload as { results?: unknown }).results : undefined;
  const collect = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
  let rows: unknown[];
  if (Array.isArray(data)) rows = data;
  else if (data && typeof data === "object") {
    const nested = data as { web?: unknown; news?: unknown; images?: unknown };
    rows = [...collect(nested.web), ...collect(nested.news), ...collect(nested.images)];
  } else {
    rows = collect(results);
  }
  const text = (value: unknown) => typeof value === "string" ? value : undefined;
  return rows.flatMap((row) => {
    const hit = (row ?? {}) as { url?: unknown; title?: unknown; description?: unknown };
    return typeof hit.url === "string" && hit.url
      ? [{ url: hit.url, title: text(hit.title), description: text(hit.description) }]
      : [];
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
