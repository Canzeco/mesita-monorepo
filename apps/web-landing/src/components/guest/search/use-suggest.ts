"use client";

// THE BAR'S GOOGLE HALF (MESITA-7298): what consumer-places-suggest finds for
// the words, leaning to the map's point. As Add a place does (MESITA-6745):
// a fast autocomplete a moment after the last key, then the deep search
// (autocomplete plus text search) after a second's rest, kept when it finds
// at least as much. One session token per search; a pick or a clear starts a
// new one.

import { useCallback, useEffect, useRef, useState } from "react";

import { suggestAll, type SearchSuggestion } from "@/lib/api/search-suggest";
import { browserSupabase } from "@/lib/supabase/browser";

import { MIN_QUERY } from "./name-filter";

const FAST_REST_MS = 250;
const DEEP_REST_MS = 1000;

type Answer = {
  /** The words it answers. */
  q: string;
  rows: SearchSuggestion[];
  failed: boolean;
  /** The deep search has answered (or failed): nothing more is coming. */
  done: boolean;
};

const NONE: Answer = { q: "", rows: [], failed: false, done: true };

export function useSuggest(
  query: string,
  near: { lat: number; lng: number } | null,
) {
  const [answer, setAnswer] = useState<Answer>(NONE);
  const token = useRef("");
  const seq = useRef(0);
  // The point is read when a search starts, never a reason to search again.
  const nearRef = useRef(near);
  useEffect(() => {
    nearRef.current = near;
  }, [near]);

  const newSession = useCallback(() => {
    token.current = crypto.randomUUID();
  }, []);

  const q = query.trim();
  const active = q.length >= MIN_QUERY;

  useEffect(() => {
    const n = ++seq.current;
    if (!active) {
      newSession();
      return;
    }
    if (!token.current) newSession();
    const ask = (mode: "fast" | "deep") =>
      suggestAll(browserSupabase(), q, token.current, nearRef.current, mode);
    const fast = setTimeout(() => {
      void ask("fast").then(
        (rows) => {
          if (n === seq.current)
            setAnswer({ q, rows, failed: false, done: false });
        },
        () => {
          if (n !== seq.current) return;
          setAnswer((was) => ({
            q,
            rows: was.q === q ? was.rows : [],
            failed: true,
            done: false,
          }));
        },
      );
    }, FAST_REST_MS);
    const deep = setTimeout(() => {
      void ask("deep").then(
        (rows) => {
          if (n !== seq.current) return;
          // Keep the fast list when the deep one finds less.
          setAnswer((was) => ({
            q,
            rows:
              was.q === q && was.rows.length > rows.length ? was.rows : rows,
            failed: false,
            done: true,
          }));
        },
        () => {
          if (n !== seq.current) return;
          setAnswer((was) =>
            was.q === q
              ? { ...was, done: true }
              : { q, rows: [], failed: true, done: true },
          );
        },
      );
    }, DEEP_REST_MS);
    return () => {
      clearTimeout(fast);
      clearTimeout(deep);
    };
  }, [q, active, newSession]);

  /** The token the current search bills under, for a Location's anchor read. */
  const sessionToken = useCallback(() => token.current, []);

  // The last answer stays on screen while the next words are asked.
  const mine = answer.q === q;
  return {
    rows: active ? answer.rows : [],
    busy: active && !(mine && answer.done),
    failed: active && mine && answer.failed,
    sessionToken,
    newSession,
  };
}
