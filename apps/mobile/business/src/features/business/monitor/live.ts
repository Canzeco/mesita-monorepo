// Monitor's lists on the place's channel (MESITA-6360; the web's
// useLiveRefresh and useLivePage of MESITA-5806).
//
// While a Monitor list is on screen and the server's `realtime` flag is on,
// the page hears `place:<id>`: a burst of events is gathered for 600 ms and
// re-reads the list once, through its Edge Function. The filter, the scroll
// and the open row stay; rows already loaded with Older are re-read with it.
// A row that was not there before is tinted for 4 s. Not on Views and
// Payouts, as on the web: neither is a row the place's events describe.

import { useIsFocused } from "expo-router";
import { useEffect, useRef, useState } from "react";

import { useLivePlace } from "@/lib/realtime";

import { useBusinessIdentity } from "../access/queries";

/** How long a burst of events is gathered into one re-read. */
export const REFRESH_AFTER_MS = 600;
/** How long a new row stays tinted. */
export const FRESH_MS = 4000;

/** The keys of the rows a re-read added: in `after`, not in `before`. None
 *  when nothing was shown before (the first read marks nothing). */
export function addedKeys(before: readonly string[], after: readonly string[]): string[] {
  if (before.length === 0) return [];
  const had = new Set(before);
  return after.filter((k) => !had.has(k));
}

/** Re-read a Monitor list on the place's events; returns the rows to tint.
 *  `refetch` resolves with the list's new data; `keysOf` names its rows. */
export function useLiveRefresh<D>(placeId: string, data: D | undefined, refetch: () => Promise<{ data?: D }>, keysOf: (data: D | undefined) => string[]): ReadonlySet<string> {
  const on = useBusinessIdentity().data?.flags.realtime === true;
  const focused = useIsFocused();
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());
  const latest = useRef({ data, refetch, keysOf });
  useEffect(() => {
    latest.current = { data, refetch, keysOf };
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useLivePlace(placeId, on && focused, () => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      const { data: shown, refetch: read, keysOf: keys } = latest.current;
      const before = keys(shown);
      void read().then(
        (r) => {
          const added = addedKeys(before, keys(r.data));
          if (added.length > 0) setFresh(new Set(added));
        },
        () => undefined,
      );
    }, REFRESH_AFTER_MS);
  });

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  useEffect(() => {
    if (fresh.size === 0) return;
    const t = setTimeout(() => setFresh(new Set()), FRESH_MS);
    return () => clearTimeout(t);
  }, [fresh]);

  return fresh;
}
