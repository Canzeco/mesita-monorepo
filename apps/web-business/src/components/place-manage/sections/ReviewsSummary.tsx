"use client";

import { useRef, useState } from "react";
import { Star, X } from "lucide-react";
import { PillSelect } from "@/components/shell/PerformanceTabs";
import { cn, numberOrNull } from "@/lib/utils";
import { PlainCard, ROW_ACTION_CLASS } from "../SettingsRows";
import { day } from "@/lib/format";
import { usePlaceContext } from "../PlaceContext";
import { useLanguage } from "@/i18n/useT";
import { useT } from "@/i18n/useT";
import { word } from "@/i18n/word";

// Reviews: one box, Google Reviews, read-only (Pato, MESITA-3401: "just
// leave Google Reviews box and don't separate by sections"). Google's rating
// and the Instagram and Facebook followers sit beside their links in the
// Links card. Update Reviews refills it from Admin › Special actions or every
// N views (MESITA-3161: no Sync button). It shows the newest three; "See all"
// opens every stored review in a modal, sortable, 10 a page (MESITA-2832,
// MESITA-3393).

type BoxState = "no-link" | "never-synced" | "syncing" | "synced" | "error";

function relative(iso: string): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "just now";
  const minutes = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return `${hours} h ago`;
}

function Stars({ value }: { value: number }) {
  const filled = Math.round(Math.min(Math.max(value, 0), 5));
  return (
    <span className="flex shrink-0 items-center gap-0.5" aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => (
        <Star
          key={i}
          className={
            "h-3 w-3 " +
            (i < filled
              ? "fill-foreground text-muted-foreground"
              : "text-muted-foreground/30")
          }
        />
      ))}
    </span>
  );
}

/** `staff`: Google's id is staff-only, so for the team a box with data
 *  reads as synced and an empty one as never synced. */
export function ReviewsSummary({ staff = true }: { staff?: boolean } = {}) {
  const t = useT();
  const { place } = usePlaceContext();
  const stored = storedSync(place.source_sync);
  const hasGoogle = staff ? !!place.google_place_id?.trim() : true;
  const reviewsState = reviewBoxState(hasGoogle, stored.google_reviews);
  const shownAt = stored.lastSyncedAt;
  const reviews = storedReviews(place.google_reviews);
  const [sort, setSort] = useState<ReviewSort>("newest");

  return (
    <PlainCard
      title={
        <>
          {t("profile.label.googleReviews")}
          {reviews.length > 0 ? <span className="text-muted-foreground ml-2 font-sans text-ds-subhead font-medium tabular-nums">{reviews.length}</span> : null}
        </>
      }
      sub={hintFor(reviewsState, reviews.length > 0 ? t("profile.label.onFile") : t("profile.label.noReviewsOnFile"), stored.errors.google_reviews, shownAt)}
      right={reviews.length > 1 ? <PillSelect label={t("profile.label.sortReviews")} value={sort} options={SORTS.map((o) => [o.key, o.label])} onPick={setSort} /> : null}
    >
      {reviews.length > 0 ? <GoogleReviewList reviews={reviews} sort={sort} /> : null}
    </PlainCard>
  );
}

function formatSyncError(raw: string): string {
  const text = raw.trim();
  if (/outstanding invoices|platform-feature-disabled/i.test(text)) {
    return "Sync could not run: too many outstanding invoices.";
  }
  return text.length > 160 ? `${text.slice(0, 157)}…` : text;
}

function hintFor(state: BoxState, detail: string, error?: string, when?: string | null): string {
  if (state === "no-link") return word("profile.label.noLinkConfigured");
  if (state === "syncing") return word("profile.label.syncing");
  if (state === "error") return error?.trim() ? formatSyncError(error) : word("profile.label.error");
  if (state === "synced") return when ? `Synced ${relative(when)} · ${detail}` : `Synced · ${detail}`;
  return `Never synced · ${detail}`;
}

export function reviewBoxState(armed: boolean, status: string | undefined): BoxState {
  if (!armed) return "no-link";
  if (status === "error") return "error";
  if (status === "synced") return "synced";
  return "never-synced";
}

function storedSync(raw: unknown): {
  lastSyncedAt: string | null;
  google?: string;
  instagram?: string;
  facebook?: string;
  google_reviews?: string;
  errors: Record<string, string>;
} {
  if (!raw || typeof raw !== "object") return { lastSyncedAt: null, errors: {} };
  const body = raw as {
    lastSyncedAt?: unknown;
    sources?: { source?: string; status?: string; error?: string | null }[];
  };
  const out: ReturnType<typeof storedSync> = {
    lastSyncedAt: typeof body.lastSyncedAt === "string" ? body.lastSyncedAt : null,
    errors: {},
  };
  for (const row of body.sources ?? []) {
    if (row.source === "google" || row.source === "instagram" || row.source === "facebook" || row.source === "google_reviews") {
      out[row.source] = row.status;
      if (row.status === "error" && row.error?.trim()) {
        out.errors[row.source] = row.error.trim();
      }
    }
  }
  return out;
}

// Anonymous (MESITA-3145, as the consumer app reads them, MESITA-2916): the
// server sends only stars, comment and date; no reviewer name is drawn.
type StoredReview = { quote: string; rating: number | null; date: string | null };

function storedReviews(raw: unknown): StoredReview[] {
  if (!Array.isArray(raw)) return [];
  const out: StoredReview[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const quote = typeof row.quote === "string"
      ? row.quote.trim()
      : typeof row.text === "string"
      ? row.text.trim()
      : "";
    if (!quote) continue;
    const rating = numberOrNull(row.rating);
    const when = typeof row.published === "string" ? row.published : row.date;
    const date = typeof when === "string" && when.trim() ? when.trim() : null;
    out.push({ quote, rating, date });
  }
  return out;
}

type ReviewSort = "newest" | "highest" | "lowest";

const PAGE = 10;
// Reviews on the card before "See all" (MESITA-3393).
const PREVIEW = 3;

const SORTS: { key: ReviewSort; label: string }[] = [
  { key: "newest", get label() { return word("profile.label.newest"); } },
  { key: "highest", get label() { return word("profile.label.highest"); } },
  { key: "lowest", get label() { return word("profile.label.lowest"); } },
];

/** Stored order is Google's; a date that won't parse keeps its stored place. */
function sortReviews<T extends { rating: number | null; date: string | null }>(
  reviews: T[],
  sort: ReviewSort,
): T[] {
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

function reviewDate(raw: string | null, lng?: string): string | null {
  if (!raw) return null;
  const t = Date.parse(raw);
  if (!Number.isFinite(t)) return raw;
  // A date with no time is a calendar date, so it keeps its own day.
  const iso = new Date(t).toISOString();
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? day(iso, "UTC", lng) : day(iso, undefined, lng);
}

/** One review: stars · the quote, clamped to three lines with More · date. */
function ReviewItem({ review }: { review: StoredReview }) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const { language } = useLanguage();
  const long = review.quote.length > 240 || review.quote.includes("\n");
  const when = reviewDate(review.date, language);
  return (
    <li className={cn(REVIEW_ROW, "py-4")}>
      <span role="img" aria-label={review.rating != null ? `${review.rating} stars` : undefined}>
        {review.rating != null ? <Stars value={review.rating} /> : null}
      </span>
      <div className="col-span-2 row-start-2 min-w-0 sm:col-span-1 sm:row-start-auto">
        <p className={"text-ds-subhead leading-relaxed whitespace-pre-line " + (expanded ? "" : "line-clamp-3")}>{review.quote}</p>
        {long ? (
          <button type="button" onClick={() => setExpanded((v) => !v)} className="text-foreground mt-1 text-ds-caption-1 font-semibold">
            {expanded ? t("profile.label.less") : t("profile.label.more")}
          </button>
        ) : null}
      </div>
      <span className="text-muted-foreground text-right text-ds-subhead whitespace-nowrap sm:text-left">{when}</span>
    </li>
  );
}

const REVIEW_ROW = "grid grid-cols-[1fr_auto] items-start gap-x-6 gap-y-2 px-4 sm:px-6 sm:grid-cols-[6rem_minmax(0,1fr)_7rem]";

/** Not every review at once (Pato, MESITA-3393: "don't show all the google
 *  Reviews in one run … click a button to show more and then open modal"):
 *  the card shows the newest few; the button opens a native <dialog> with
 *  the sort and 10 a page. showModal() makes the page behind inert and
 *  Escape closes it. */
function GoogleReviewList({ reviews, sort }: { reviews: StoredReview[]; sort: ReviewSort }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement | null>(null);
  // The full list renders only while the modal is open.
  const [open, setOpen] = useState(false);
  const preview = sortReviews(reviews, sort).slice(0, PREVIEW);

  return (
    <>
      <div aria-hidden className={cn(REVIEW_ROW, "bg-thead border-hairline text-muted-foreground hidden border-t py-3 text-ds-footnote font-medium sm:grid")}>
        <span>{t("profile.label.stars")}</span>
        <span>{t("profile.label.review")}</span>
        <span>{t("profile.label.date")}</span>
      </div>
      <ul className="divide-hairline border-hairline divide-y border-t">
        {preview.map((review) => (
          <ReviewItem key={review.quote} review={review} />
        ))}
      </ul>
      <div className="border-hairline flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 sm:px-6">
        <span className="text-muted-foreground text-ds-footnote tabular-nums">
          {t("profile.label.showing")}{" "}{preview.length}{" "}{t("profile.label.of")}{" "}{reviews.length}
        </span>
        {reviews.length > PREVIEW ? (
          <button
            type="button"
            onClick={() => {
              setOpen(true);
              dialog.current?.showModal();
            }}
            className={ROW_ACTION_CLASS}
          >
            {t("profile.label.seeAllReviews")}
          </button>
        ) : null}
      </div>
      <dialog
        ref={dialog}
        aria-label={t("profile.label.googleReviews")}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          // p-0 + inner wrapper: a click on the <dialog> itself is the backdrop.
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
        className="bg-background m-auto h-[min(48rem,calc(100dvh-2rem))] w-[min(40rem,calc(100vw-2rem))] rounded-3xl border-0 p-0 shadow-elev backdrop:bg-ds-dim"
      >
        <div className="flex h-full flex-col gap-3 p-4 sm:p-5">
          <div className="flex shrink-0 items-center justify-between gap-3">
            <p className="font-semibold">{t("profile.label.googleReviews2")}{" "}{reviews.length}</p>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              aria-label={t("profile.label.closeReviews")}
              className="hover:bg-muted inline-flex size-9 items-center justify-center rounded-full"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
          {open ? <AllReviews reviews={reviews} /> : null}
        </div>
      </dialog>
    </>
  );
}

function AllReviews({ reviews }: { reviews: StoredReview[] }) {
  const t = useT();
  const [sort, setSort] = useState<ReviewSort>("newest");
  const [limit, setLimit] = useState(PAGE);
  const sorted = sortReviews(reviews, sort);
  const shown = sorted.slice(0, limit);
  const rest = sorted.length - shown.length;

  return (
    <>
      <div className="flex shrink-0 flex-wrap gap-2" role="group" aria-label={t("profile.label.sortReviews")}>
        {SORTS.map((option) => (
          <button
            key={option.key}
            type="button"
            aria-pressed={sort === option.key}
            onClick={() => {
              setSort(option.key);
              setLimit(PAGE);
            }}
            className={
              "inline-flex h-8 items-center rounded-full border px-3 text-ds-caption-1 font-medium " +
              (sort === option.key
                ? "bg-foreground text-background border-foreground"
                : "text-muted-foreground hover:text-foreground")
            }
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ul className="divide-hairline -mx-4 flex min-w-0 flex-col divide-y sm:-mx-6">
          {shown.map((review, i) => (
            <ReviewItem key={`${sort}-${i}`} review={review} />
          ))}
        </ul>
        {rest > 0 ? (
          <button
            type="button"
            onClick={() => setLimit((n) => n + PAGE)}
            className="my-2 inline-flex h-9 items-center rounded-full border px-4 text-ds-subhead font-semibold"
          >
            {t("profile.label.show")}{" "}{Math.min(PAGE, rest)}{" "}{t("profile.label.more2")}{" "}{rest}{" "}{t("profile.label.left")}
          </button>
        ) : null}
      </div>
    </>
  );
}
