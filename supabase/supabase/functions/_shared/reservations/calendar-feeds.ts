// The one writer of public.consumer_calendar_feeds (MESITA-5448): the guest's
// private calendar feed links (consumer-calendar-link-get makes and
// switches them) and the read stamp a calendar leaves when it fetches its
// link (public-calendar-feed-get). Reads stay with their callers.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** Stamp last_read_at on the link a calendar just read. */
export async function stampCalendarFeedRead(admin: SupabaseClient, token: string) {
  return await admin
    .from("consumer_calendar_feeds")
    .update({ last_read_at: new Date().toISOString() })
    .eq("token", token);
}

/** Create the given calendar links, one row per (consumer_id, calendar). */
export async function upsertCalendarFeeds(
  admin: SupabaseClient,
  rows: Array<{
    consumer_id: string;
    calendar: string;
    token: string;
    created_at: string;
    last_read_at: null;
    off: boolean;
  }>,
  opts: { ignoreDuplicates?: boolean } = {},
) {
  return await admin
    .from("consumer_calendar_feeds")
    .upsert(rows, { onConflict: "consumer_id,calendar", ignoreDuplicates: opts.ignoreDuplicates === true });
}

/** Switch one of the guest's calendar links off (true) or on (false). */
export async function setCalendarFeedOff(
  admin: SupabaseClient,
  consumerId: string,
  calendar: string,
  off: boolean,
) {
  return await admin
    .from("consumer_calendar_feeds")
    .update({ off })
    .eq("consumer_id", consumerId)
    .eq("calendar", calendar);
}
