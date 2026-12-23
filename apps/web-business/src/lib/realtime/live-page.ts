"use client";

// Monitor's lists on the place's channel (MESITA-5806).
//
// useLiveRefresh: an event re-reads the page on the server (router.refresh),
// once for a burst of events, and later when the tab is hidden. The URL does
// not change, so the owner's filters stay; the page is not remounted, so the
// scroll and the open row stay.
//
// useLivePage: a list's own state, refreshed in place. The server's new first
// page replaces the old first page; rows the owner already loaded with Older
// stay below it; a row that was not there before is marked for a moment.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { usePlaceEvent } from "./place-channel";
import { mergeLivePage, type Paged } from "./live-merge";

/** How long a burst of events is gathered into one re-read. */
const REFRESH_AFTER_MS = 600;
/** How long a new row stays marked. */
const FRESH_MS = 4000;

/** Re-read the open page on the place's events; `again` replaces the server's
 *  re-read on a page that must outlive a failed one (Activity › Bids). */
export function useLiveRefresh(again?: () => void): void {
  const router = useRouter();
  const read = useRef<() => void>(() => {});
  useEffect(() => {
    read.current = again ?? (() => router.refresh());
  }, [again, router]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const missed = useRef(false);

  usePlaceEvent(() => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      missed.current = true;
      return;
    }
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      read.current();
    }, REFRESH_AFTER_MS);
  });

  useEffect(() => {
    const back = () => {
      if (document.visibilityState !== "visible" || !missed.current) return;
      missed.current = false;
      read.current();
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
}

/** The component form of useLiveRefresh, for a server page. */
export function LiveRefresh(): null {
  useLiveRefresh();
  return null;
}

/** A list's page that follows the server's re-reads, and the rows just added. */
export function useLivePage<R, P extends Paged<R>>(initial: P, key: (row: R) => string) {
  const [page, setPage] = useState(initial);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());
  const [seen, setSeen] = useState(initial);
  const [firstCount, setFirstCount] = useState(initial.rows.length);

  // A new `initial` is the server's re-read (router.refresh): merge it in,
  // during render, as React does for state derived from a prop.
  if (initial !== seen) {
    const merged = mergeLivePage(page, initial, key, firstCount);
    setSeen(initial);
    setFirstCount(initial.rows.length);
    setPage(merged.page);
    if (merged.added.length > 0) setFresh(new Set(merged.added));
  }

  useEffect(() => {
    if (fresh.size === 0) return;
    const t = setTimeout(() => setFresh(new Set()), FRESH_MS);
    return () => clearTimeout(t);
  }, [fresh]);

  return { page, setPage, fresh };
}
