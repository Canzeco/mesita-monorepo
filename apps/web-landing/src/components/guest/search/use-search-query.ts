"use client";

// THE BAR (split from SearchClient.tsx, MESITA-7024): the field's words,
// `?q=` in the address, Home's hand-off, and the loaded places whose names
// match (name-filter.ts).

import { useEffect, useMemo, useRef, useState } from "react";

import type { Place } from "@/lib/api/places";

import { filterByName, MIN_QUERY } from "./name-filter";

export function useSearchQuery(
  initialQuery: string,
  catalog: Place[],
  /** The field is another one on each side of md, and only one is in sight. */
  wide: boolean,
) {
  // THE BAR: a local filter over the loaded places (name-filter.ts).
  const [query, setQuery] = useState(initialQuery);
  // `q` in the address follows the field (MESITA-6628): replaced, never
  // pushed, so Back still leaves Search; dropped when the field is cleared.
  useEffect(() => {
    const url = new URL(window.location.href);
    const q = query.trim();
    if ((url.searchParams.get("q") ?? "") === q) return;
    if (q) url.searchParams.set("q", q);
    else url.searchParams.delete("q");
    window.history.replaceState(window.history.state, "", url);
  }, [query]);
  // HOME'S HAND-OFF IS LOSSLESS (MESITA-6636): Home's wide field opens
  // Search on the first letter, so a Search that opens with `?q=` takes the
  // keyboard with the caret after the words and the typing carries on here.
  // Letters typed on Home while the page was still loading push a longer
  // `?q=` into this same Search: the field takes those words too. A bare
  // /search leaves focus alone (the phone's keyboard stays down).
  const [seenQuery, setSeenQuery] = useState(initialQuery);
  if (seenQuery !== initialQuery) {
    setSeenQuery(initialQuery);
    setQuery(initialQuery);
  }
  const barInputRef = useRef<HTMLInputElement | null>(null);
  // Once per `?q=`, on the field in sight, while it still holds those words.
  const handedRef = useRef("");
  useEffect(() => {
    const input = barInputRef.current;
    if (!initialQuery || handedRef.current === initialQuery) return;
    if (!input || input.offsetParent === null) return;
    handedRef.current = initialQuery;
    if (input.value !== initialQuery) return;
    input.focus({ preventScroll: true });
    const end = input.value.length;
    input.setSelectionRange(end, end);
  }, [initialQuery, wide]);
  const querying = query.trim().length >= MIN_QUERY;
  const matches = useMemo(
    () => (querying ? filterByName(catalog, query) : []),
    [querying, catalog, query],
  );

  return { query, setQuery, barInputRef, querying, matches };
}
