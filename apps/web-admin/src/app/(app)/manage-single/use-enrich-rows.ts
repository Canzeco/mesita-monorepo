"use client";

// Single Place › Find › a held row's Rebuild (the Enrich the Admin card
// runs): Starting… while the click is in flight, Enriching after, and the
// last error.

import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { enrichPlace, type PlaceHit } from "@/app/(app)/manage-multiple/actions";
import { confirmFor } from "@/app/(app)/manage-multiple/run-places";
import type { FindRow } from "./find-results";

export function useEnrichRows({
  added,
  setCatalog,
  setCatalogTotal,
}: {
  added: ReadonlyMap<string, string>;
  setCatalog: Dispatch<SetStateAction<PlaceHit[] | null>>;
  setCatalogTotal: Dispatch<SetStateAction<number | null>>;
}) {
  const [startingIds, setStartingIds] = useState<ReadonlySet<string>>(new Set());
  const [enrichingIds, setEnrichingIds] = useState<ReadonlySet<string>>(new Set());
  const [enrichErrors, setEnrichErrors] = useState<Readonly<Record<string, string>>>({});
  const enrichFlight = useRef(new Set<string>());

  /** Same Enrich as the Admin card, a paid run, so it asks first, the
   *  confirm Multiple Places asks for one place. Starting… while the call is
   *  in flight, then Enriching until a fresh catalogue read says otherwise.
   *  A second click does nothing. Failure puts the verbs back. */
  async function enrichRow(row: FindRow) {
    const id = row.mesitaId ?? (row.googleId ? added.get(row.googleId) : undefined);
    if (!id || enrichFlight.current.has(id)) return;
    if (row.placeHit?.enriching === true || enrichingIds.has(id)) return;
    const ask = confirmFor("enrich", 1);
    if (ask) {
      const text = row.placeHit?.enriched ? `This place is already enriched. ${ask}` : ask;
      if (!window.confirm(text)) return;
    }
    enrichFlight.current.add(id);
    setStartingIds((s) => new Set(s).add(id));
    setEnrichErrors((e) => {
      if (!(id in e)) return e;
      const next = { ...e };
      delete next[id];
      return next;
    });
    let failed: string | null = null;
    try {
      const r = await enrichPlace(id);
      if (!r.ok) failed = r.error;
    } catch (err) {
      failed = err instanceof Error ? err.message : "Unexpected error";
    } finally {
      enrichFlight.current.delete(id);
      setStartingIds((s) => {
        const next = new Set(s);
        next.delete(id);
        return next;
      });
    }
    if (failed) {
      const message = failed;
      setEnrichErrors((e) => ({ ...e, [id]: message }));
      return;
    }
    setEnrichingIds((s) => new Set(s).add(id));
    // Its states moved: the next Find reads the catalogue again.
    setCatalog(null);
    setCatalogTotal(null);
  }

  return { startingIds, enrichingIds, setEnrichingIds, enrichErrors, enrichRow };
}
