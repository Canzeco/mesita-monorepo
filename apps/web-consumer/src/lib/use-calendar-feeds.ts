"use client";

// The guest's three calendar links (MESITA-3954, MESITA-4041), shared by
// Bookings' Calendar tab and a booking's "Keep in your calendar"
// (MESITA-5308), so turning one on in either place updates both. Asked again
// when the guest comes back from the calendar's own tab, so a calendar that
// just read its link shows Connected without a reload.

import { useEffect } from "react";
import { apiGetCalendarFeeds, CALENDAR_FEEDS_KEY, type CalendarFeeds } from "@/lib/api/calendar";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { timeAgo } from "@/lib/time-ago";
import { useCachedQuery } from "@/lib/use-cached-query";

export function useCalendarFeeds() {
  const getSupabase = useLazyBrowserSupabase();
  const feeds = useCachedQuery<CalendarFeeds>(CALENDAR_FEEDS_KEY, () => apiGetCalendarFeeds(getSupabase()), {
    ttl: 60_000,
  });
  const { reload } = feeds;

  useEffect(() => {
    const again = () => {
      if (document.visibilityState === "visible") reload();
    };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
    };
  }, [reload]);

  return { ...feeds, getSupabase };
}

/** "Synced 5m ago" from a calendar's last read of its link. */
export function syncedLabel(at: string): string {
  const ago = timeAgo(at);
  if (ago === "now") return "Synced just now";
  return /\d[mhd]$/.test(ago) ? `Synced ${ago} ago` : `Synced ${ago}`;
}
