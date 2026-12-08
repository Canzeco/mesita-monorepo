// Google Reviews' rules (web-business sections/ReviewsSummary.tsx, a cited
// port): the box's state, its line, the stored reviews and their sorts.

export type BoxState = "no-link" | "never-synced" | "syncing" | "synced" | "error";
export type StoredReview = { quote: string; rating: number | null; date: string | null };
export type ReviewSort = "newest" | "highest" | "lowest";

export const REVIEW_PAGE = 10;
export const REVIEW_PREVIEW = 3;
export const SORTS: { key: ReviewSort; label: string }[] = [
  { key: "newest", label: "Newest" },
  { key: "highest", label: "Highest" },
  { key: "lowest", label: "Lowest" },
];

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number.parseFloat(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function relative(iso: string, now: number): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "just now";
  const minutes = Math.max(0, Math.round((now - then) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} h ago`;
}

function formatSyncError(raw: string): string {
  const text = raw.trim();
  if (/outstanding invoices|platform-feature-disabled/i.test(text)) return "Sync could not run: too many outstanding invoices.";
  return text.length > 160 ? `${text.slice(0, 157)}…` : text;
}

export function boxStateLabel(state: BoxState): string {
  if (state === "no-link") return "No link configured";
  if (state === "never-synced") return "Never synced";
  if (state === "syncing") return "Syncing";
  if (state === "error") return "Error";
  return "Synced";
}

export function reviewBoxState(armed: boolean, status: string | undefined): BoxState {
  if (!armed) return "no-link";
  if (status === "error") return "error";
  if (status === "synced") return "synced";
  return "never-synced";
}

/** The box's line under its title. */
export function hintFor(state: BoxState, detail: string, error: string | undefined, when: string | null, now = Date.now()): string {
  if (state === "no-link") return "No link configured";
  if (state === "syncing") return "Syncing";
  if (state === "error") return error?.trim() ? formatSyncError(error) : "Error";
  if (state === "synced") return when ? `Synced ${relative(when, now)} · ${detail}` : `Synced · ${detail}`;
  return `Never synced · ${detail}`;
}

/** The place's source_sync: when it last synced and Google Reviews' status. */
export function storedSync(raw: unknown): { lastSyncedAt: string | null; status?: string; error?: string } {
  if (!raw || typeof raw !== "object") return { lastSyncedAt: null };
  const body = raw as { lastSyncedAt?: unknown; sources?: { source?: string; status?: string; error?: string | null }[] };
  const out: { lastSyncedAt: string | null; status?: string; error?: string } = {
    lastSyncedAt: typeof body.lastSyncedAt === "string" ? body.lastSyncedAt : null,
  };
  for (const row of Array.isArray(body.sources) ? body.sources : []) {
    if (row?.source !== "google_reviews") continue;
    out.status = row.status;
    if (row.status === "error" && row.error?.trim()) out.error = row.error.trim();
  }
  return out;
}

/** Anonymous, as guests read them: stars, comment and date only. */
export function storedReviews(raw: unknown): StoredReview[] {
  if (!Array.isArray(raw)) return [];
  const out: StoredReview[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const quote = typeof row.quote === "string" ? row.quote.trim() : typeof row.text === "string" ? row.text.trim() : "";
    if (!quote) continue;
    const when = typeof row.published === "string" ? row.published : row.date;
    out.push({ quote, rating: num(row.rating), date: typeof when === "string" && when.trim() ? when.trim() : null });
  }
  return out;
}

/** Stored order is Google's; a date that won't parse keeps its stored place. */
export function sortReviews<T extends { rating: number | null; date: string | null }>(reviews: T[], sort: ReviewSort): T[] {
  const indexed = reviews.map((review, i) => ({ review, i }));
  const time = (d: string | null) => (d ? Date.parse(d) : Number.NaN);
  indexed.sort((a, b) => {
    if (sort === "newest") {
      const ta = time(a.review.date);
      const tb = time(b.review.date);
      if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return tb - ta;
      return a.i - b.i;
    }
    const ra = a.review.rating ?? (sort === "highest" ? -1 : 6);
    const rb = b.review.rating ?? (sort === "highest" ? -1 : 6);
    if (ra !== rb) return sort === "highest" ? rb - ra : ra - rb;
    return a.i - b.i;
  });
  return indexed.map((x) => x.review);
}

/** "21 Nov 2026": a date with no time keeps its own calendar day. */
export function reviewDay(raw: string | null, lng: string): string | null {
  if (!raw) return null;
  const t = Date.parse(raw);
  if (!Number.isFinite(t)) return raw;
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric", ...(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? { timeZone: "UTC" } : {}) };
  try {
    return new Date(t).toLocaleDateString(lng === "en" ? "en-GB" : lng, opts);
  } catch {
    return new Date(t).toISOString().slice(0, 10);
  }
}
