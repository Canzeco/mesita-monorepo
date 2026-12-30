"use client";

import { useEffect, useRef, useState } from "react";
import { Clock, Users } from "lucide-react";
import { Trans } from "react-i18next";
import { usePlaceProfileT } from "@mesita/place-profile";

import { useT } from "@/i18n/useT";
import { apiListActivityFeed, type ActivityFeedItem } from "@/lib/api/activity";
import { isMesitaPlaceId } from "@/lib/place-route";
import { browserSupabase } from "@/lib/supabase/browser";

import { Face, feedWho, shortAgo } from "./SocialRow";

// THE PLACE'S SOCIAL TAB ON THE WEB (MESITA-6440), after the phone's
// features/place/screens/social.tsx: the Social rows for this one place,
// newest first, in one white card. The place is the screen, so a row
// is the face, who did what, and when; no place photo. A visitor reads what
// the server sends anyone without an account: "Guest", age and sex, the
// day. No Realtime: the list is read when the tab opens, and Show more reads
// the next page (signed out, the server pages by `shown`).
// SHOW MORE ANSWERS ONLY ITS OWN LIST (MESITA-6058): each read carries the
// list's generation; a page that comes back after the place changed is
// dropped. A failed page says so above Show more.

const CARD =
  "bg-card border-border flex flex-col overflow-hidden rounded-ds-md border";

type State =
  | { status: "loading" }
  | { status: "failed" }
  | {
      status: "ready";
      items: ActivityFeedItem[];
      next: string | null;
      more: boolean;
      moreFailed: boolean;
    };

export function SocialPlaceList({ placeId }: { placeId: string }) {
  // A Google-only card has no activity: the empty card, no call.
  const mesita = isMesitaPlaceId(placeId);
  const [state, setState] = useState<State>(() =>
    mesita
      ? { status: "loading" }
      : {
          status: "ready",
          items: [],
          next: null,
          more: false,
          moreFailed: false,
        },
  );
  // Bumped by Try again: the read below runs once more.
  const [tries, setTries] = useState(0);
  const t = useT();
  const pt = usePlaceProfileT();
  const generation = useRef(0);

  useEffect(() => {
    if (!mesita) return;
    let live = true;
    generation.current += 1;
    apiListActivityFeed(browserSupabase(), null, undefined, placeId)
      .then((page) => {
        if (!live) return;
        generation.current += 1;
        setState({
          status: "ready",
          items: page.items,
          next: page.next,
          more: false,
          moreFailed: false,
        });
      })
      .catch(() => {
        if (!live) return;
        generation.current += 1;
        setState({ status: "failed" });
      });
    return () => {
      live = false;
    };
  }, [mesita, placeId, tries]);

  const loadMore = () => {
    if (state.status !== "ready" || !state.next || state.more) return;
    const shown = state;
    const mine = generation.current;
    setState({ ...shown, more: true, moreFailed: false });
    apiListActivityFeed(
      browserSupabase(),
      null,
      shown.next ?? undefined,
      placeId,
      shown.items.length,
    )
      .then((page) => {
        if (generation.current !== mine) return;
        setState({
          status: "ready",
          items: [...shown.items, ...page.items],
          next: page.next,
          more: false,
          moreFailed: false,
        });
      })
      .catch(() => {
        if (generation.current !== mine) return;
        setState({ ...shown, more: false, moreFailed: true });
      });
  };

  if (state.status === "loading") {
    return (
      <ul
        className={`${CARD} divide-border divide-y`}
        aria-busy
        data-place-social="loading"
      >
        {[0, 1, 2].map((i) => (
          <li key={i} className="flex items-center gap-3 p-4">
            <span className="bg-bone h-11 w-11 shrink-0 rounded-full" />
            <span className="bg-bone rounded-ds-xs h-4 flex-1" />
          </li>
        ))}
      </ul>
    );
  }
  if (state.status === "failed") {
    return (
      <div className={CARD}>
        <div
          className="flex flex-col items-center gap-4 p-6"
          data-place-social="failed"
        >
          <p className="text-muted-foreground text-center text-[15px]/5">
            {t("place.social.loadFailed")}
          </p>
          <button
            type="button"
            className="bg-primary text-primary-foreground h-9 rounded-full px-4 text-[15px]/5 font-semibold active:scale-[0.98]"
            onClick={() => {
              setState({ status: "loading" });
              setTries((n) => n + 1);
            }}
          >
            {t("social.tryAgain")}
          </button>
        </div>
      </div>
    );
  }
  // Nobody yet: the package's empty Activity screen words (the phone's).
  if (state.items.length === 0 && !state.next) {
    return (
      <div
        className="flex flex-col items-center gap-2 px-6 py-12 text-center"
        data-place-social="empty"
      >
        <Users
          className="text-muted-foreground h-8 w-8"
          strokeWidth={1.75}
          aria-hidden
        />
        <p className="text-foreground text-base font-semibold">
          {pt("noActivityTitle")}
        </p>
        <p className="text-muted-foreground max-w-[32ch] text-[15px]/5">
          {pt("noActivityLine")}
        </p>
      </div>
    );
  }
  return (
    <div className={CARD} data-place-social="list">
      <ul className="divide-border flex flex-col divide-y">
        {/* No row id from the EF: two rows can share time, kind and name,
            so the position makes the key unique. The list only grows at its
            end, so a row keeps its key across Show more. */}
        {state.items.map((item, i) => (
          <li
            key={`${i}-${item.at}-${item.kind}-${feedWho(item.person)}`}
            className="flex items-center gap-3 p-4"
          >
            <Face person={item.person} />
            <span className="min-w-0 flex-1">
              <span className="text-foreground line-clamp-2 text-[15px] leading-snug">
                <Trans
                  t={t}
                  i18nKey={`place.social.row.${item.person.private ? "savedPrivate" : item.kind}`}
                  values={{ who: feedWho(item.person) }}
                  tOptions={{ interpolation: { escapeValue: true } }}
                  components={{ who: <span className="font-semibold" /> }}
                />
              </span>
              <span className="text-muted-foreground mt-0.5 flex items-center gap-0.5 text-[12px]/4">
                <Clock className="h-3 w-3" strokeWidth={2.25} aria-hidden />
                {shortAgo(item.at)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {state.moreFailed ? (
        <p
          role="alert"
          className="text-muted-foreground border-border border-t px-4 py-3 text-center text-[12px]/4"
        >
          {t("place.social.loadMoreFailed")}
        </p>
      ) : null}
      {state.next ? (
        <button
          type="button"
          onClick={loadMore}
          disabled={state.more}
          className="text-foreground hover:bg-muted/50 border-border h-11 w-full border-t text-[15px]/5 font-semibold disabled:opacity-60"
        >
          {state.more ? t("social.loading") : t("social.showMore")}
        </button>
      ) : null}
    </div>
  );
}
