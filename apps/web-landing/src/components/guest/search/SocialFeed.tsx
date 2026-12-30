"use client";

import { useEffect, useRef, useState } from "react";
import { Users } from "lucide-react";
import Link from "next/link";
import { Trans } from "react-i18next";

import { useT } from "@/i18n/useT";
import { apiListActivityFeed, type ActivityFeedItem } from "@/lib/api/activity";
import { placeHref } from "@/lib/place-route";
import { browserSupabase } from "@/lib/supabase/browser";
import type { Coords } from "@/lib/use-user-location";
import { cn } from "@/lib/utils";

import { Skeleton } from "../home/Skeleton";
import { Face, feedWho, shortAgo } from "../home/SocialRow";
import { ROW } from "./SearchListRow";

// THE GUIDE'S SOCIAL TAB (MESITA-8176): who liked or opened which place, near
// the map's centre, as the server sends it to a visitor with no account:
// "Guest", an age on their sex's colour, and the day. Never a photo of a
// person, a name or a handle. Read when the tab opens and again when the map
// loads somewhere else; no Realtime. A page that answers after the list
// changed is dropped (SocialPlaceList.tsx has the same rule).

type Feed = {
  /** The read this answers. */
  key: string;
  items: ActivityFeedItem[];
  next: string | null;
  failed: boolean;
  more: "idle" | "busy" | "failed";
};

const BUTTON =
  "bg-ds-fill text-ds-ink focus-visible:ring-ds-ink h-11 cursor-pointer rounded-full px-5 text-[15px] leading-5 font-semibold outline-none focus-visible:ring-2 disabled:opacity-60";

export function SocialFeed({
  center,
  scrolls,
}: {
  /** The map's centre, null until it is known. */
  center: Coords | null;
  /** A phone's lowered sheet does not scroll. */
  scrolls: boolean;
}) {
  const t = useT();
  const [tries, setTries] = useState(0);
  const [feed, setFeed] = useState<Feed | null>(null);
  const lat = center?.lat;
  const lng = center?.lng;
  const key = `${lat},${lng},${tries}`;
  const live = useRef(key);

  useEffect(() => {
    live.current = key;
    if (lat === undefined || lng === undefined) return;
    apiListActivityFeed(browserSupabase(), { lat, lng })
      .then((page) => ({ ...page, failed: false }))
      .catch(() => ({ items: [], next: null, failed: true }))
      .then((page) => {
        if (live.current === key) setFeed({ key, ...page, more: "idle" });
      });
    return () => {
      live.current = "";
    };
  }, [key, lat, lng]);

  const loading = feed?.key !== key;
  const showMore = () => {
    if (!feed?.next || loading || feed.more === "busy" || !center) return;
    const shown = feed;
    setFeed({ ...shown, more: "busy" });
    apiListActivityFeed(
      browserSupabase(),
      center,
      shown.next ?? undefined,
      undefined,
      shown.items.length,
    )
      .then((page) => {
        if (live.current !== shown.key) return;
        setFeed({
          ...shown,
          items: [...shown.items, ...page.items],
          next: page.next,
          more: "idle",
        });
      })
      .catch(() => {
        if (live.current === shown.key) setFeed({ ...shown, more: "failed" });
      });
  };

  return (
    <div
      className={cn(
        "scrollbar-thin-dark relative z-0 flex min-h-0 flex-1 flex-col overscroll-contain px-4 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] md:px-5",
        scrolls ? "overflow-y-auto" : "overflow-hidden",
      )}
      aria-busy={loading}
      data-search-list
      data-guide-social
    >
      {!feed || (loading && feed.items.length === 0) ? (
        <ul role="list" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <li key={i} className={ROW}>
              <Skeleton className="size-11 shrink-0 rounded-full" />
              <span className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-4/5 rounded-(--ds-radius-xs)" />
                <Skeleton className="h-3 w-1/5 rounded-(--ds-radius-xs)" />
              </span>
            </li>
          ))}
        </ul>
      ) : feed.failed ? (
        <div className="flex flex-col items-center gap-3 px-2 pt-6 pb-8 text-center">
          <p role="alert" className="text-ds-muted text-[15px] leading-5">
            {t("guest.search.social.failed")}
          </p>
          <button
            type="button"
            onClick={() => setTries((n) => n + 1)}
            className={BUTTON}
          >
            {t("social.tryAgain")}
          </button>
        </div>
      ) : feed.items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-2 pt-6 pb-8 text-center">
          <Users
            aria-hidden
            className="text-ds-muted size-8"
            strokeWidth={1.75}
          />
          <p className="text-ds-muted text-[15px] leading-5">
            {t("guest.search.social.none")}
          </p>
        </div>
      ) : (
        <>
          <ul
            role="list"
            aria-label={t("guest.search.tabs.social")}
            className={cn("transition-opacity", loading && "opacity-55")}
          >
            {/* No row id from the server: the list only grows at its end, so
                the position keeps the key. */}
            {feed.items.map((item, i) => (
              <li
                key={`${i}-${item.at}-${item.placeId}-${item.kind}`}
                className={ROW}
              >
                <Face person={item.person} />
                <span className="min-w-0 flex-1">
                  <span className="text-ds-ink line-clamp-2 text-[15px] leading-5">
                    <Trans
                      t={t}
                      i18nKey={`guest.search.social.row.${item.kind}`}
                      values={{
                        who: feedWho(item.person),
                        place: item.place.name,
                      }}
                      tOptions={{ interpolation: { escapeValue: true } }}
                      components={{
                        who: <span />,
                        // The place's link covers the row.
                        place: (
                          <Link
                            href={placeHref(item.place.slug || item.place.id)}
                            scroll={false}
                            className="focus-visible:after:ring-ds-ink after:rounded-ds-lg font-semibold outline-none after:absolute after:inset-0 focus-visible:after:ring-2"
                          />
                        ),
                      }}
                    />
                  </span>
                  <span className="text-ds-muted block text-[13px] leading-[18px]">
                    {shortAgo(item.at)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          {feed.more === "failed" ? (
            <p
              role="alert"
              className="text-ds-muted pt-2 text-center text-[13px] leading-[18px]"
            >
              {t("place.social.loadMoreFailed")}
            </p>
          ) : null}
          {feed.next ? (
            <button
              type="button"
              onClick={showMore}
              disabled={loading || feed.more === "busy"}
              className={cn(BUTTON, "my-3 shrink-0 self-center")}
            >
              {feed.more === "busy"
                ? t("social.loading")
                : t("social.showMore")}
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}
