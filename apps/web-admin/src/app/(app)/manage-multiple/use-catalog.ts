"use client";

// Every place on Mesita, read batch by batch from the browser, so a failed
// batch keeps what loaded and Retry resumes from the cursor (MESITA-3942).

import { useEffect, useRef, useState } from "react";
import { listPlacesBatch, type PlaceHit } from "./actions";
import { MAX_CATALOG_BATCHES } from "./search-tab-constants";

type Catalog = {
  places: PlaceHit[];
  total: number | null;
  cursor: string | null;
  batches: number;
  loading: boolean;
  error: string | null;
};

const START: Catalog = { places: [], total: null, cursor: null, batches: 0, loading: true, error: null };

const byName = (a: PlaceHit, b: PlaceHit) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

export function useCatalog() {
  const [catalog, setCatalog] = useState<Catalog>(START);
  const started = useRef(false);

  async function read(from: Catalog) {
    let at = from;
    try {
      while (at.batches < MAX_CATALOG_BATCHES) {
        const r = await listPlacesBatch(at.cursor);
        if (!r.ok) return setCatalog({ ...at, loading: false, error: r.error });
        at = {
          ...at,
          places: [...at.places, ...r.data.places],
          total: r.data.total === null ? at.total : Math.max(at.total ?? 0, r.data.total),
          cursor: r.data.next,
          batches: at.batches + 1,
        };
        if (!at.cursor) break;
        setCatalog(at);
      }
    } catch (err) {
      return setCatalog({ ...at, loading: false, error: err instanceof Error ? err.message : String(err) });
    }
    // Sorted once, after the last batch, so rows do not jump while loading.
    setCatalog({ ...at, places: [...at.places].sort(byName), loading: false });
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void read(START);
  }, []);

  return {
    ...catalog,
    reload: () => {
      setCatalog(START);
      void read(START);
    },
    retry: () => {
      const from = { ...catalog, loading: true, error: null };
      setCatalog(from);
      void read(from);
    },
  };
}
