"use client";

import { useEffect, useRef, useState } from "react";
import { Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiListActivityFeed, type ActivityFeedItem, type SocialBlocked } from "@/lib/api/activity";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { Face, VERB, feedWho, shortAgo } from "@/components/consumer/home/SocialFeed";
import { useLiveFeed } from "@/lib/realtime/use-live-feed";
import { useT } from "@/i18n/useT";

// THE PLACE'S SOCIAL TAB (Pato, MESITA-3417: "social is just the
// notifications for one given place. easy peasy. like all the people that saw
// that profile"): Home › Social's rows for this one place, newest first. The
// place is the screen, so a row is the face, who did what, and when; no place
// photo. Who is named follows Home › Social (consumer-activity-list).
// IN A CARD LIKE REVIEWS (Pato, MESITA-3418: "put social in a box, same as
// with google review"): a white rounded card on the page's grey, rows split
// by hairlines, Show more its last row; every state sits in the same card.
// NEW POSTS COUNT LIVE (MESITA-5798): while the tab is open, each like of
// this place on the shared feed channel raises "N new posts" as the card's
// first row; a tap reads the list again. The list never moves by itself, and
// nothing polls.
// SHOW MORE ANSWERS ONLY ITS OWN LIST (MESITA-6058): each read carries the
// list's generation; a page that comes back after the place changed, or after
// the list was read again, is dropped. A failed page says so above Show more.

const CARD = "bg-card border-border divide-border flex flex-col divide-y overflow-hidden rounded-xl border";

type State =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "blocked"; why: SocialBlocked }
  | { status: "ready"; items: ActivityFeedItem[]; next: string | null; more: boolean; moreFailed: boolean };

export function PlaceSocialList({ placeId }: { placeId: string }) {
  const supabase = useBrowserSupabase();
  const [state, setState] = useState<State>({ status: "loading" });
  // Bumped by Try again: the read below runs once more.
  const [tries, setTries] = useState(0);
  // New posts of this place heard since the list was read.
  const [newCount, setNewCount] = useState(0);
  const t = useT();
  // The list's generation: bumped by every first read, so a Show more page
  // read for an older list (another place, or before a re-read) is dropped.
  const generation = useRef(0);
  useLiveFeed((event) => {
    if (!event.resync && event.id === placeId) setNewCount((n) => n + 1);
  });

  useEffect(() => {
    let live = true;
    generation.current += 1;
    apiListActivityFeed(supabase, null, undefined, placeId)
      .then((page) => {
        if (!live) return;
        // A Show more begun while this read was out belongs to the list
        // this answer replaces.
        generation.current += 1;
        setNewCount(0);
        setState(
          page.blocked
            ? { status: "blocked", why: page.blocked }
            : { status: "ready", items: page.items, next: page.next, more: false, moreFailed: false },
        );
      })
      .catch(() => {
        if (!live) return;
        generation.current += 1;
        setState({ status: "failed" });
      });
    return () => {
      live = false;
    };
  }, [supabase, placeId, tries]);

  const loadMore = () => {
    if (state.status !== "ready" || !state.next || state.more) return;
    const shown = state;
    const mine = generation.current;
    setState({ ...shown, more: true, moreFailed: false });
    apiListActivityFeed(supabase, null, shown.next ?? undefined, placeId)
      .then((page) => {
        if (generation.current !== mine) return;
        setState({ status: "ready", items: [...shown.items, ...page.items], next: page.next, more: false, moreFailed: false });
      })
      .catch(() => {
        if (generation.current !== mine) return;
        setState({ ...shown, more: false, moreFailed: true });
      });
  };

  const newPosts =
    newCount > 0 ? (
      <button
        type="button"
        onClick={() => setTries((n) => n + 1)}
        aria-live="polite"
        className="bg-muted/60 text-foreground type-meta h-9 w-full font-semibold"
        data-place-social-new
      >
        {t("social.newPosts", { count: newCount })}
      </button>
    ) : null;

  if (state.status === "loading") {
    return (
      <ul className={CARD} aria-busy data-place-social="loading">
        {[0, 1, 2].map((i) => (
          <li key={i} className="flex items-center gap-3 p-4">
            <span className="bg-bone h-11 w-11 shrink-0 rounded-full" />
            <span className="bg-bone h-4 flex-1 rounded" />
          </li>
        ))}
      </ul>
    );
  }
  if (state.status === "failed") {
    return (
      <div className={CARD}>
        <div className="flex flex-col items-center gap-4 p-6" data-place-social="failed">
          <p className="text-muted-foreground text-center text-sm">
            Couldn&apos;t load this place&apos;s activity.
          </p>
          <Button
            type="button"
            className="text-sm font-semibold active:scale-[0.98]"
            onClick={() => {
              setState({ status: "loading" });
              setTries((n) => n + 1);
            }}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }
  if (state.status === "blocked") {
    // The guest's language (MESITA-5954): Home's own blocked keys.
    const title = t(`home.social.blocked.${state.why}.title`);
    const description = t(`home.social.blocked.${state.why}.description`);
    return (
      <div className={CARD}>
        <p className="text-muted-foreground p-6 text-center text-sm" data-place-social="blocked">
          {title}. {description}
        </p>
      </div>
    );
  }
  if (state.items.length === 0 && !state.next) {
    return (
      <div className={CARD}>
        {newPosts}
        <p className="text-muted-foreground p-6 text-center text-sm" data-place-social="empty">
          {t("home.social.emptyPlace")}
        </p>
      </div>
    );
  }
  return (
    <div className={CARD} data-place-social="list">
      {newPosts}
      <ul className="divide-border flex flex-col divide-y">
        {/* No row id from the EF: two rows can share time, kind and name,
            so the position makes the key unique. The list only grows at its
            end, so a row keeps its key across Show more. */}
        {state.items.map((item, i) => (
          <li key={`${i}-${item.at}-${item.kind}-${feedWho(item.person)}`} className="flex items-center gap-3 p-4">
            <Face person={item.person} />
            <span className="min-w-0 flex-1">
              <span className="text-foreground line-clamp-2 text-sm leading-snug">
                <span className="font-semibold">{feedWho(item.person)}</span> {VERB[item.kind]} this place
              </span>
              <span className="text-muted-foreground mt-0.5 flex items-center gap-0.5 text-xs">
                <Clock className="h-3 w-3" strokeWidth={2.25} aria-hidden />
                {shortAgo(item.at)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {state.moreFailed ? (
        <p role="alert" className="text-muted-foreground px-4 py-3 text-center text-xs" data-place-social-more-failed>
          Couldn&apos;t load more.
        </p>
      ) : null}
      {state.next ? (
        <button
          type="button"
          onClick={loadMore}
          disabled={state.more}
          className="text-foreground hover:bg-muted/50 h-11 w-full text-sm font-semibold disabled:opacity-60"
        >
          {state.more ? "Loading…" : "Show more"}
        </button>
      ) : null}
    </div>
  );
}
