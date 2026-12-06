"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiListPayPlacesBatched, apiListPayPlacesPage, apiListVouchers, apiPayPlaceCheckout, type PayDoor, type PayPlace } from "@/lib/api/wallet";
import { useBalanceLive } from "@/lib/realtime/use-balance-live";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";

/** The places the guest can pay at now (consumer-pay-places-list,
 *  nearest first when `at` is known). Read at once, again when `at` arrives,
 *  and when the guest's balance changes anywhere (MESITA-5803: the list keeps
 *  drawing while the new answer comes; a failed read keeps the last list). */
export function usePayPlaces(at: { lat: number; lng: number } | null): { places: PayPlace[] | null } {
  const getSupabase = useLazyBrowserSupabase();
  const [places, setPlaces] = useState<PayPlace[] | null>(null);
  const [nonce, setNonce] = useState(0);
  // `at` is a new object each render; its numbers are the key.
  const lat = at?.lat ?? null;
  const lng = at?.lng ?? null;

  useEffect(() => {
    let cancelled = false;
    void apiListPayPlacesBatched(getSupabase(), lat !== null && lng !== null ? { lat, lng } : null)
      .then((r) => {
        if (!cancelled) setPlaces(r.places);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [getSupabase, lat, lng, nonce]);

  useBalanceLive(useCallback(() => setNonce((n) => n + 1), []));
  return { places };
}

/** ONE BATCH AT A TIME (MESITA-5312, Pato: "when i load or open the buy
 *  credits page or pay page i feel that you are actually loading all the
 *  instances and that is wrong"): the door's first page (its lane's Batch
 *  size, Admin › Discovery › Lanes) when the list opens, the next on
 *  `more`. A new door or location starts over. Nothing is read while `door`
 *  is null (the list is closed).
 *
 *  A LATER PAGE THAT FAILS (MESITA-6054) keeps `hasMore` true, so the list
 *  foot stays; `more` then asks for the same page again, when the foot is
 *  seen again. A first page that fails is `failed` (the Try again screen). */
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
  // `at` is a new object each render; its numbers are the key.
  const lat = at?.lat ?? null;
  const lng = at?.lng ?? null;
  const atKey = lat !== null && lng !== null ? `${lat},${lng}` : "";
  const [nonce, setNonce] = useState(0);
  const listKey = `${nonce}:${door ?? ""}:${atKey}`;
  // Pages belong to the list they were read for; another key reads as empty.
  // `failedAt` is the offset whose read failed last (null after a good read).
  const [state, setState] = useState<{ key: string; places: PayPlace[]; next: number | null; failedAt: number | null } | null>(null);
  // `tries` re-asks for the same offset after it failed.
  const [want, setWant] = useState<{ key: string; offset: number; tries: number }>({ key: listKey, offset: 0, tries: 0 });
  const offset = want.key === listKey ? want.offset : 0;
  const tries = want.key === listKey ? want.tries : 0;
  const mine = state?.key === listKey ? state : null;

  useEffect(() => {
    if (!door) return;
    let cancelled = false;
    void apiListPayPlacesPage(getSupabase(), lat !== null && lng !== null ? { lat, lng } : null, door, offset)
      .then((r) => {
        if (cancelled) return;
        setState((prev) => {
          const kept = prev?.key === listKey && offset > 0 ? prev.places : [];
          const seen = new Set(kept.map((p) => p.place_id));
          return { key: listKey, places: [...kept, ...r.places.filter((p) => !seen.has(p.place_id))], next: r.nextOffset, failedAt: null };
        });
      })
      .catch(() => {
        if (cancelled) return;
        setState((prev) => (prev?.key === listKey ? { ...prev, failedAt: offset } : { key: listKey, places: [], next: null, failedAt: offset }));
      });
    return () => {
      cancelled = true;
    };
  }, [getSupabase, lat, lng, door, listKey, offset, tries]);

  // LIVE BALANCES (MESITA-5803): a balance event at a place the list holds
  // (MESITA-5891: not any place) re-reads every page held, from the first,
  // and swaps the list in one piece, so the rows keep their place and nothing
  // blanks while it reads. Only the event starts it: the list it belongs to
  // is the one on screen when the event comes (kept in `latest`).
  const latest = useRef({ lat, lng, door, listKey, offset });
  useEffect(() => {
    latest.current = { lat, lng, door, listKey, offset };
  });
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
    const { lat: qLat, lng: qLng, door: qDoor, listKey: qKey, offset: qOffset } = latest.current;
    if (!qDoor || quiet === 0) return;
    const qAt = qLat !== null && qLng !== null ? { lat: qLat, lng: qLng } : null;
    let cancelled = false;
    void (async () => {
      const held: PayPlace[] = [];
      let from = 0;
      let next: number | null = null;
      // Up to and including the page that starts at `offset`.
      for (;;) {
        const r = await apiListPayPlacesPage(getSupabase(), qAt, qDoor, from);
        held.push(...r.places);
        next = r.nextOffset;
        if (next === null || next > qOffset || next <= from) break;
        from = next;
      }
      if (cancelled) return;
      const seen = new Set<string>();
      const places = held.filter((p) => (seen.has(p.place_id) ? false : (seen.add(p.place_id), true)));
      setState((prev) => (prev?.key === qKey ? { key: qKey, places, next, failedAt: null } : prev));
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [getSupabase, quiet]);

  const next = mine?.next ?? null;
  const failed = mine !== null && mine.failedAt !== null && mine.places.length === 0;
  // A later page failed: the foot stays, and seeing it asks for that page again.
  const retrying = mine !== null && mine.failedAt === offset && mine.places.length > 0;
  const more = useCallback(() => {
    if (retrying) setWant((w) => ({ key: listKey, offset, tries: (w.key === listKey ? w.tries : 0) + 1 }));
    else if (next !== null) setWant((w) => (w.key === listKey && w.offset >= next ? w : { key: listKey, offset: next, tries: 0 }));
  }, [listKey, next, offset, retrying]);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  return {
    places: mine && !failed ? mine.places : null,
    // A page in flight past the last one read: the foot waits for it. A page
    // that failed keeps the foot, so it can be asked for again.
    hasMore: (next !== null && offset < next) || retrying,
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
  }, [getSupabase, placeId, nonce]);

  const retry = useCallback(() => {
    setAnswer(null);
    setNonce((n) => n + 1);
  }, []);
  if (!placeId) return { ok: null, failed: false, retry };
  if (kept !== undefined) return { ok: kept, failed: false, retry };
  const mine = answer?.id === placeId ? answer : null;
  return { ok: mine?.ok ?? null, failed: mine?.failed === true, retry };
}
