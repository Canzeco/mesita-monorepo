"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiListPayPlacesBatched, apiListPayPlacesPage, apiListVouchers, apiPayPlaceCheckout, PAY_BATCH_DEFAULT, type PayDoor, type PayPlace } from "@/lib/api/wallet";
import { useBalanceLive } from "@/lib/realtime/use-balance-live";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";

/** The places the guest can pay at now (consumer-pay-places-list,
 *  nearest first when `at` is known). Read at once, again when `at` arrives,
 *  on `refresh`, and when the guest's balance changes anywhere (MESITA-5803:
 *  the list keeps drawing while the new answer comes). */
export function usePayPlaces(at: { lat: number; lng: number } | null): {
  places: PayPlace[] | null;
  /** How many the list shows at once (the Paypage lane's Batch size, MESITA-5263). */
  batch: number;
  failed: boolean;
  loading: boolean;
  refresh: () => void;
} {
  const getSupabase = useLazyBrowserSupabase();
  const [places, setPlaces] = useState<PayPlace[] | null>(null);
  const [batch, setBatch] = useState(PAY_BATCH_DEFAULT);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const atKey = at ? `${at.lat},${at.lng}` : "";
  const requestKey = `${nonce}:${atKey}`;
  const loading = settledKey !== requestKey;

  useEffect(() => {
    let cancelled = false;
    void apiListPayPlacesBatched(getSupabase(), at)
      .then((r) => {
        if (cancelled) return;
        setPlaces(r.places);
        setBatch(r.batch);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setSettledKey(requestKey);
      });
    return () => {
      cancelled = true;
    };
    // getSupabase is a new function each render (useLazyBrowserSupabase):
    // listing it would re-read in a loop. `at` is keyed by atKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce, atKey]);

  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  useBalanceLive(refresh);
  return { places, batch, failed, loading, refresh };
}

/** ONE BATCH AT A TIME (MESITA-5312, Pato: "when i load or open the buy
 *  credits page or pay page i feel that you are actually loading all the
 *  instances and that is wrong"): the door's first page (its lane's Batch
 *  size, Admin › Discovery › Lanes) when the list opens, the next on
 *  `more`. A new door or location starts over. Nothing is read while `door`
 *  is null (the list is closed). */
export function usePayPlacePages(
  at: { lat: number; lng: number } | null,
  door: PayDoor | null,
): {
  places: PayPlace[] | null;
  hasMore: boolean;
  failed: boolean;
  more: () => void;
  refresh: () => void;
} {
  const getSupabase = useLazyBrowserSupabase();
  const atKey = at ? `${at.lat},${at.lng}` : "";
  const [nonce, setNonce] = useState(0);
  const listKey = `${nonce}:${door ?? ""}:${atKey}`;
  // Pages belong to the list they were read for; another key reads as empty.
  const [state, setState] = useState<{ key: string; places: PayPlace[]; next: number | null; failed: boolean } | null>(null);
  const [want, setWant] = useState<{ key: string; offset: number }>({ key: listKey, offset: 0 });
  const offset = want.key === listKey ? want.offset : 0;
  const mine = state?.key === listKey ? state : null;

  useEffect(() => {
    if (!door) return;
    let cancelled = false;
    void apiListPayPlacesPage(getSupabase(), at, door, offset)
      .then((r) => {
        if (cancelled) return;
        setState((prev) => {
          const kept = prev?.key === listKey && offset > 0 ? prev.places : [];
          const seen = new Set(kept.map((p) => p.place_id));
          return { key: listKey, places: [...kept, ...r.places.filter((p) => !seen.has(p.place_id))], next: r.nextOffset, failed: false };
        });
      })
      .catch(() => {
        if (cancelled) return;
        setState((prev) => (prev?.key === listKey ? { ...prev, failed: true } : { key: listKey, places: [], next: null, failed: true }));
      });
    return () => {
      cancelled = true;
    };
    // getSupabase is a new function each render; `at` is keyed by listKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey, offset]);

  // LIVE BALANCES (MESITA-5803): a balance event at a place the list holds
  // (MESITA-5891: not any place) re-reads every page held, from the first,
  // and swaps the list in one piece, so the rows keep their place and nothing
  // blanks while it reads.
  const [quiet, setQuiet] = useState(0);
  const heldIds = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    heldIds.current = new Set((mine?.places ?? []).map((p) => p.place_id.toLowerCase()));
  }, [mine]);
  const shows = useCallback((placeId: string) => heldIds.current.has(placeId), []);
  useBalanceLive(
    useCallback(() => setQuiet((n) => n + 1), []),
    { shows },
  );
  useEffect(() => {
    if (!door || quiet === 0) return;
    let cancelled = false;
    void (async () => {
      const held: PayPlace[] = [];
      let from = 0;
      let next: number | null = null;
      // Up to and including the page that starts at `offset`.
      for (;;) {
        const r = await apiListPayPlacesPage(getSupabase(), at, door, from);
        held.push(...r.places);
        next = r.nextOffset;
        if (next === null || next > offset || next <= from) break;
        from = next;
      }
      if (cancelled) return;
      const seen = new Set<string>();
      const places = held.filter((p) => (seen.has(p.place_id) ? false : (seen.add(p.place_id), true)));
      setState((prev) => (prev?.key === listKey ? { key: listKey, places, next, failed: false } : prev));
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // Only the event starts it; the list it belongs to is read inside.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quiet]);

  const next = mine?.next ?? null;
  const more = useCallback(() => {
    if (next !== null) setWant((w) => (w.key === listKey && w.offset >= next ? w : { key: listKey, offset: next }));
  }, [listKey, next]);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  const failed = mine?.failed === true && mine.places.length === 0;
  return {
    places: mine && !failed ? mine.places : null,
    // A page in flight past the last one read: the foot waits for it.
    hasMore: next !== null && offset < next,
    failed,
    more,
    refresh,
  };
}

/** ONE READ PER PLACE (MESITA-5908): a hit remounts on every key the guest
 *  types, so the answers are kept by place_id for the browser session (this
 *  module lives until a full reload; the bill-open gate still refuses
 *  server-side if a switch moved since), and a read in flight is shared, never repeated. Only an answer
 *  is kept: a failed read is forgotten, so its retry asks again. */
const checkoutAnswers = new Map<string, boolean>();
const checkoutReads = new Map<string, Promise<boolean>>();

function readCheckout(getSupabase: () => Parameters<typeof apiPayPlaceCheckout>[0], placeId: string): Promise<boolean> {
  const inFlight = checkoutReads.get(placeId);
  if (inFlight) return inFlight;
  const read = apiPayPlaceCheckout(getSupabase(), placeId)
    .then((ok) => {
      checkoutAnswers.set(placeId, ok);
      return ok;
    })
    .finally(() => checkoutReads.delete(placeId));
  checkoutReads.set(placeId, read);
  return read;
}

/** A SEARCH HIT'S OFFERS (MESITA-6053): a Mesita place found by name on Buy
 *  Credits is not in the loaded list either, so what it sells is read alone
 *  (consumer-vouchers-list, the place's Offers read) before the hit offers
 *  Buy Credits. `sell` and `vouchers_on_sale` come back as the list's
 *  PayPlace carries them. Kept per place like the checkout answer; a failed
 *  read is forgotten so a retry asks again. */
const offerAnswers = new Map<string, PlaceOffersRead>();
const offerReads = new Map<string, Promise<PlaceOffersRead>>();

export type PlaceOffersRead = { sell: string[]; vouchers_on_sale: boolean | undefined };

function readOffers(getSupabase: () => Parameters<typeof apiListVouchers>[0], placeId: string): Promise<PlaceOffersRead> {
  const inFlight = offerReads.get(placeId);
  if (inFlight) return inFlight;
  const read = apiListVouchers(getSupabase(), placeId)
    .then(({ money }) => {
      const answer: PlaceOffersRead = { sell: money?.sell ?? [], vouchers_on_sale: money?.vouchers_on_sale };
      offerAnswers.set(placeId, answer);
      return answer;
    })
    .finally(() => offerReads.delete(placeId));
  offerReads.set(placeId, read);
  return read;
}

/** What a search hit sells: null while it loads and after a failed read.
 *  Nothing is read while `placeId` is null. */
export function usePlaceOffers(placeId: string | null): { offers: PlaceOffersRead | null; failed: boolean } {
  const getSupabase = useLazyBrowserSupabase();
  const [answer, setAnswer] = useState<{ id: string; offers: PlaceOffersRead | null; failed: boolean } | null>(null);
  const kept = placeId ? offerAnswers.get(placeId) : undefined;

  useEffect(() => {
    if (!placeId || offerAnswers.has(placeId)) return;
    let cancelled = false;
    void readOffers(getSupabase, placeId)
      .then((offers) => {
        if (!cancelled) setAnswer({ id: placeId, offers, failed: false });
      })
      .catch(() => {
        if (!cancelled) setAnswer({ id: placeId, offers: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
    // getSupabase is a new function each render (useLazyBrowserSupabase).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeId]);

  if (!placeId) return { offers: null, failed: false };
  if (kept !== undefined) return { offers: kept, failed: false };
  const mine = answer?.id === placeId ? answer : null;
  return { offers: mine?.offers ?? null, failed: mine?.failed === true };
}

/** A SEARCH HIT'S CHECKOUT (Pato, 2026-12-04, MESITA-5782): a Mesita place
 *  found by name is not in the loaded list, so its Pay Bill flag is read
 *  alone (consumer-pay-place-name-get). `ok` is null while it loads and after
 *  a failed read: the hit draws no Pay until the server says yes. A failed
 *  read sets `failed` and `retry` asks again (MESITA-5908). Nothing is read
 *  while `placeId` is null. */
export function usePayPlaceCheckout(placeId: string | null): { ok: boolean | null; failed: boolean; retry: () => void } {
  const getSupabase = useLazyBrowserSupabase();
  const [answer, setAnswer] = useState<{ id: string; ok: boolean | null; failed: boolean } | null>(null);
  const [nonce, setNonce] = useState(0);
  const kept = placeId ? checkoutAnswers.get(placeId) : undefined;

  useEffect(() => {
    if (!placeId || checkoutAnswers.has(placeId)) return;
    let cancelled = false;
    void readCheckout(getSupabase, placeId)
      .then((ok) => {
        if (!cancelled) setAnswer({ id: placeId, ok, failed: false });
      })
      .catch(() => {
        if (!cancelled) setAnswer({ id: placeId, ok: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
    // getSupabase is a new function each render (useLazyBrowserSupabase).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeId, nonce]);

  const retry = useCallback(() => {
    setAnswer(null);
    setNonce((n) => n + 1);
  }, []);
  if (!placeId) return { ok: null, failed: false, retry };
  if (kept !== undefined) return { ok: kept, failed: false, retry };
  const mine = answer?.id === placeId ? answer : null;
  return { ok: mine?.ok ?? null, failed: mine?.failed === true, retry };
}
