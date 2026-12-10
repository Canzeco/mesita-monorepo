"use client";

// HOME › SOCIAL ON THE WEB (MESITA-6440): what other people view and like
// around the visitor, one event per row, newest first. Cut from the old
// guest web's SocialFeed.tsx (f89818baa^, 1,621 lines) to the rows, the
// strip and the paging; the phone (apps/mobile features/social/screens/
// feed-screen.tsx) wins on look and words.
//
// WHAT A VISITOR SEES IS WHAT THE SERVER SENDS AN ANONYMOUS CALLER
// (consumer-activity-list): every person is "Guest", their age on their
// sex's colour (a grey disc with no age), never a photo or a handle, and
// every time cut to its day. The web adds nothing and reconstructs nobody.
//
//   (34) Guest viewed Taquería Orinoco                       [▢]
//        ◷ 14h · 0.5 km
//
// TWO DOORS PER ROW. The face and the name open /app: a person's card is the
// phone's (there is no /home/social/person on the web). The place's name and
// its photo open the place, the J5 way (/place/<slug>).
//
// NO REALTIME AND NO TIMER (MESITA-6440, decision): the feed never asks by
// itself. The strip ("Up to date") reads the newest page again when tapped,
// so the CSP needs no wss and an idle tab makes no calls.
//
// THE TIME IS THE PHONE'S CLOCK ("14h", "3d"): the server cuts an anonymous
// event's time to 00:00Z of its day, so the clock counts from there. It
// reveals nothing more than the day.

import { Fragment, Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Clock, MapPin, RotateCw, Users } from "lucide-react";
import { SizedImg } from "@mesita/place-profile";

import { useT } from "@/i18n/useT";
import { APP_PAGE } from "@/lib/anonymous";
import {
  apiListActivityFeed,
  type ActivityFeedItem,
  type ActivityFeedPage,
  type ActivityKind,
  type ActivityPerson,
  type ActivityPlace,
} from "@/lib/api/activity";
import { browserSupabase } from "@/lib/supabase/browser";
import { placePath } from "@/components/guest/place/place-links";
import { cn } from "@/lib/utils";

import { HomeBanner } from "./HomeBanner";
import { pairAfter } from "./home-pairs";
import { SocialFace } from "./SocialFace";
import { LINK_WORD_CLASS, SocialRowSentence } from "./SocialRowSentence";

/** The English words for the stored kinds; the keys never change. Rows say
 *  them through the catalogs (`home.social.row.<kind>`). */
export const VERB: Record<ActivityKind, string> = {
  saved: "liked",
  viewed: "viewed",
};

/** "now", "5m", "2h", "3d", "1w": the phone's ago() (apps/mobile
 *  lib/when.ts). */
export function shortAgo(iso: string, now = Date.now()): string {
  const mins = Math.floor(Math.max(0, now - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(mins) || mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return `${Math.floor(days / 7)}w`;
}

/** "1.2 km", "14 km": the phone's km(). */
export function km(value: number): string {
  return `${value < 10 ? value.toFixed(1) : Math.round(value).toString()} km`;
}

/** Who leads the line: the name the server sends ("Guest"). */
export function feedWho(person: ActivityPerson): string {
  return person.name || "Guest";
}

/** The face: the person's age on their sex's colour, else a grey disc.
 *  Never an <img> of a person. */
export function Face({ person }: { person: ActivityPerson }) {
  return <SocialFace sex={person.sex} age={person.age} />;
}

/** The place's own address on the web (J5's placePath): its slug, else its
 *  id. */
export function socialPlaceHref(place: ActivityPlace): string {
  return placePath(place.slug || place.id);
}

/** The place's first photo; none for a Google-only place (the phone's
 *  api.ts). */
function placePhoto(place: ActivityPlace): string | null {
  if (place.googleOnly === true || place.from_google === true) return null;
  return place.photos?.[0] ?? null;
}

/** The place's photo, else its initial on the grey fill. `block`: inside a
 *  link an inline box would lose its size. */
function Thumb({ place }: { place: ActivityPlace }) {
  const photo = placePhoto(place);
  return (
    <span className="bg-muted flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl">
      {photo ? (
        <SizedImg src={photo} size="thumb" alt="" className="h-full w-full object-cover" />
      ) : (
        <span aria-hidden className="text-sm font-semibold">
          {place.name.slice(0, 1)}
        </span>
      )}
    </span>
  );
}

/** One event's identity: who, what, where, when. Signed out, every name is
 *  "Guest" and every time a day, so two rows can share it; the list adds
 *  the row's position to its React key. */
export function eventKey(item: Pick<ActivityFeedItem, "placeId" | "kind" | "at" | "person">): string {
  return `${item.placeId}|${item.kind}|${item.at}|${item.person.name}`;
}

/** How long a newly read event glows before it fades (MESITA-2535). */
export const FRESH_MS = 4_000;

function FeedRow({ item, fresh }: { item: ActivityFeedItem; fresh: boolean }) {
  const t = useT();
  const who = feedWho(item.person);
  const placeHref = socialPlaceHref(item.place);
  return (
    <li
      className={cn(
        "hover:bg-muted/40 flex items-center gap-3 px-4 py-3.5 transition-colors duration-1000",
        fresh && "bg-muted",
      )}
      data-social-row
    >
      <Link
        href={APP_PAGE}
        aria-label={t("home.social.profileOf", { name: who })}
        className="focus-visible:ring-ring shrink-0 rounded-full outline-none focus-visible:ring-2"
        data-social-person
      >
        <Face person={item.person} />
      </Link>
      <span className="min-w-0 flex-1">
        <span className="text-foreground line-clamp-2 text-sm leading-snug">
          <SocialRowSentence
            kind={item.kind}
            who={who}
            place={item.place.name}
            whoAs={<Link href={APP_PAGE} className={LINK_WORD_CLASS} />}
            placeAs={<Link href={placeHref} className={LINK_WORD_CLASS} />}
          />
        </span>
        <span className="text-muted-foreground mt-0.5 flex min-w-0 items-center gap-1 text-xs" data-social-quiet>
          <span className="flex shrink-0 items-center gap-0.5" data-social-ago>
            <Clock className="h-3 w-3" strokeWidth={2.25} aria-hidden />
            {shortAgo(item.at)}
          </span>
          {item.distanceKm != null ? (
            <>
              <span aria-hidden>·</span>
              {/* THE PLACE'S DISTANCE, NEVER THE EVENT'S (MESITA-2946). */}
              <span className="flex shrink-0 items-center gap-0.5" data-social-place-km>
                <MapPin className="h-3 w-3" strokeWidth={2.25} aria-hidden />
                {km(item.distanceKm)}
              </span>
            </>
          ) : null}
        </span>
      </span>
      <Link
        href={placeHref}
        aria-label={item.place.name}
        className="focus-visible:ring-ring block shrink-0 rounded-xl outline-none focus-visible:ring-2"
        data-social-place
      >
        <Thumb place={item.place} />
      </Link>
    </li>
  );
}

/** The newest page laid over the pages already held (MESITA-3220): it
 *  replaces the rows its span covers and keeps the older ones with their
 *  cursor. When it does not reach the held rows, more arrived than a page
 *  holds, and it starts the list again rather than leave a hole. Times
 *  compare as the server's own strings. */
export function mergeNewestPage(held: ActivityFeedPage | null, page: ActivityFeedPage): ActivityFeedPage {
  const last = page.items[page.items.length - 1];
  if (!held || !last || !page.next) return page;
  const newestHeld = held.items[0];
  if (!newestHeld || newestHeld.at < last.at) return page;
  // A signed-out visitor's times are cut to the day, so a held row can tie
  // the page's last one without being on it.
  const onPage = new Set(page.items.map(eventKey));
  const older = held.items.filter((it) => it.at < last.at || (it.at === last.at && !onPage.has(eventKey(it))));
  return older.length > 0 ? { items: [...page.items, ...older], next: held.next } : page;
}

/** How far ahead of the view the next page is asked for. */
const FEED_AHEAD = "600px";
/** Failed page reads in a row before the list stops asking until a re-read. */
const FEED_MORE_TRIES = 3;
const FEED_MORE_RETRY_MS = 2000;
/** Rows the loading band draws: enough to run past the screen's foot. */
const SKELETON_ROWS = 10;

function Bone({ className }: { className: string }) {
  return <span className={cn("bg-bone block animate-pulse rounded", className)} />;
}

/** One row of the band, empty: the loading list's and the next page's. */
function SkeletonRow() {
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      <Bone className="h-11 w-11 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1">
        <div className="flex h-5 items-center">
          <Bone className="h-3.5 w-3/5" />
        </div>
        <div className="mt-0.5 flex h-4 items-center">
          <Bone className="h-3 w-2/5" />
        </div>
      </div>
      <Bone className="h-12 w-12 shrink-0 rounded-xl" />
    </div>
  );
}

/** Loading is the feed it waits for, block for block (MESITA-2701). */
export function FeedSkeleton() {
  return (
    <div className="bg-card flex-1 pb-6" data-social-loading aria-busy>
      <div className="divide-border border-border bg-card divide-y border-b">
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <SkeletonRow key={i} />
        ))}
      </div>
    </div>
  );
}

/** THE STRIP (MESITA-5204): one thin grey line above the first event.
 *  "Checking for new events" with the mark spinning while a read runs, else
 *  "Up to date". A tap reads the newest page again. */
export function SocialStrip({ busy, onTap }: { busy: boolean; onTap: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onTap}
      aria-live="polite"
      className="bg-muted border-border text-muted-foreground flex h-7 w-full items-center justify-center gap-1.5 border-b text-xs transition-colors"
      data-social-strip
    >
      <RotateCw aria-hidden className={cn("h-3 w-3 shrink-0", busy && "animate-spin")} strokeWidth={2} />
      <span>{busy ? t("social.checkingEvents") : t("social.upToDate")}</span>
    </button>
  );
}

/** The plain message a state shows in place of the list. */
function FeedNotice({
  title,
  line,
  action,
}: {
  title: string;
  line?: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center" data-social-notice>
      <Users className="text-muted-foreground h-8 w-8" strokeWidth={1.75} aria-hidden />
      <p className="text-foreground text-base font-semibold">{title}</p>
      {line ? <p className="text-muted-foreground max-w-[32ch] text-sm">{line}</p> : null}
      {action ? (
        <button
          type="button"
          onClick={action.onClick}
          className="bg-primary text-primary-foreground mt-1 h-9 rounded-full px-4 text-sm font-semibold"
        >
          {action.label}
        </button>
      ) : null}
    </div>
  );
}

type FeedFrom = { lat: number; lng: number } | null;

/** What survives leaving Social for a place and coming back: the last list,
 *  for the point it was read at. Back on Social it repaints at once while
 *  the newest page is read again. */
let lastFeed: (ActivityFeedPage & { fromKey: string }) | null = null;

function keyOf(from: FeedFrom): string {
  return from ? `${from.lat.toFixed(2)},${from.lng.toFixed(2)}` : "none";
}

type FeedState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; items: ActivityFeedItem[]; next: string | null };

/** Home › Social. `from` is Home's active location; with no point, the
 *  server is asked with none. */
export function SocialFeed({ from = null }: { from?: FeedFrom }) {
  return (
    <Suspense fallback={<FeedSkeleton />}>
      <SocialFeedBody key={keyOf(from)} from={from} />
    </Suspense>
  );
}

function SocialFeedBody({ from }: { from: FeedFrom }) {
  const t = useT();
  const fromKey = keyOf(from);
  const [state, setState] = useState<FeedState>(() =>
    lastFeed?.fromKey === fromKey
      ? { status: "ready", items: lastFeed.items, next: lastFeed.next }
      : { status: "loading" },
  );
  // Bumped by Try again and the strip: the effect reads the newest page.
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  // The events already shown (null before the first load, which glows
  // nothing) and the ones that just arrived.
  const seenRef = useRef<Set<string> | null>(
    lastFeed?.fromKey === fromKey ? new Set(lastFeed.items.map(eventKey)) : null,
  );
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const freshTimer = useRef<number | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement>(null);
  const footRef = useRef<HTMLDivElement>(null);
  const loadingMore = useRef(false);
  const moreFails = useRef(0);
  const [moreRound, setMoreRound] = useState(0);
  const [gaveUp, setGaveUp] = useState(false);

  const reread = () => {
    if (busy) return;
    setBusy(true);
    moreFails.current = 0;
    setGaveUp(false);
    setAttempt((n) => n + 1);
  };

  // The newest page: on opening, on a moved point (a new body) and on a
  // tap. It lays its rows over what is held.
  useEffect(() => {
    let cancelled = false;
    apiListActivityFeed(browserSupabase(), from)
      .then((page) => {
        if (cancelled) return;
        const keys = page.items.map(eventKey);
        const seen = seenRef.current;
        const arrived = seen ? keys.filter((k) => !seen.has(k)) : [];
        seenRef.current = new Set([...(seen ?? []), ...keys]);
        if (arrived.length > 0) {
          setFresh(new Set(arrived));
          window.clearTimeout(freshTimer.current);
          freshTimer.current = window.setTimeout(() => setFresh(new Set()), FRESH_MS);
        }
        const merged = mergeNewestPage(lastFeed?.fromKey === fromKey ? lastFeed : null, page);
        lastFeed = { ...merged, fromKey };
        setState({ status: "ready", items: merged.items, next: merged.next });
        setBusy(false);
      })
      .catch(() => {
        if (cancelled) return;
        setBusy(false);
        // A failed re-read keeps the list on screen; only a first load that
        // fails shows the error.
        setState((prev) => (prev.status === "ready" ? prev : { status: "error" }));
      });
    return () => {
      cancelled = true;
    };
    // `from` is read through fromKey: the body is keyed by it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromKey, attempt]);

  useEffect(() => () => window.clearTimeout(freshTimer.current), []);

  // The next page (MESITA-3220): the foot of the list nearing the view asks.
  // Signed out the server pages by `shown`, how many events are held.
  const next = state.status === "ready" ? state.next : null;
  useEffect(() => {
    const el = footRef.current;
    if (!next || gaveUp || !el) return;
    let cancelled = false;
    const settle = () => {
      loadingMore.current = false;
      if (!cancelled) setMoreRound((n) => n + 1);
    };
    const root = rootRef.current?.closest<HTMLElement>("[data-home-scroller]") ?? null;
    const io = new IntersectionObserver(
      (seen) => {
        if (!seen.some((e) => e.isIntersecting) || loadingMore.current) return;
        loadingMore.current = true;
        const held = lastFeed?.fromKey === fromKey ? lastFeed : null;
        apiListActivityFeed(browserSupabase(), from, next, undefined, held?.items.length ?? 0)
          .then((page) => {
            moreFails.current = 0;
            // The point moved, or a re-read restarted the list: this page no
            // longer follows what is held.
            if (lastFeed?.fromKey === fromKey && lastFeed.next === next) {
              const have = new Set(lastFeed.items.map(eventKey));
              const items = [...lastFeed.items, ...page.items.filter((it) => !have.has(eventKey(it)))];
              lastFeed = { items, next: page.next, fromKey };
              seenRef.current = new Set([...(seenRef.current ?? []), ...items.map(eventKey)]);
              setState({ status: "ready", items, next: page.next });
            }
            settle();
          })
          .catch(() => {
            moreFails.current += 1;
            if (moreFails.current >= FEED_MORE_TRIES) setGaveUp(true);
            window.setTimeout(settle, FEED_MORE_RETRY_MS);
          });
      },
      // Home's scroller when there is one, else the window.
      { root, rootMargin: `${FEED_AHEAD} 0px` },
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next, moreRound, gaveUp, fromKey]);

  if (state.status === "loading") return <FeedSkeleton />;
  if (state.status === "error") {
    return (
      <FeedNotice
        title={t("home.social.failedTitle")}
        action={{
          label: t("social.tryAgain"),
          onClick: () => {
            setState({ status: "loading" });
            setAttempt((n) => n + 1);
          },
        }}
      />
    );
  }
  const rows = state.items;
  const more = next != null && !gaveUp;
  return (
    <div ref={rootRef} className="bg-card flex-1 pb-6" data-social-feed>
      <SocialStrip busy={busy} onTap={reread} />
      {rows.length === 0 && !more ? (
        <FeedNotice title={t("home.social.emptyTitle")} line={t("home.social.emptyLine")} />
      ) : (
        <ul role="list" aria-label="Social" className="divide-border border-border bg-card divide-y border-b">
          {rows.map((item, i) => (
            <Fragment key={`${i}-${eventKey(item)}`}>
              <FeedRow item={item} fresh={fresh.has(eventKey(item))} />
              {/* Home's Your place · Referrals pair, counted as on Nearby and
                Popular (MESITA-6610, home-pairs.ts). */}
              {pairAfter(i, rows.length, !more) ? <HomeBanner inFeed /> : null}
            </Fragment>
          ))}
          {more && (
            <li aria-hidden data-social-more>
              <div ref={footRef}>
                <SkeletonRow />
              </div>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
