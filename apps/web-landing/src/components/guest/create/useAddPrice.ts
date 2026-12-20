"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { addPricing, type AddPricing } from "@/lib/api/add-place";
import { browserSupabase } from "@/lib/supabase/browser";

/** How long Continue waits for the price before it opens without one. */
const PRICE_WAIT_MS = 8000;

// THE PRICE, READ BEFORE THE BOX OPENS (MESITA-7487): the box opened with the
// photo and a bare Continue, and US$20 came seconds later. `early` says when a
// visitor is close to adding: the Add page at once, the search bar when it
// lists a place not on Mesita. One read serves every box; a failed one is
// asked again by the next box.

/** `price`: undefined while it loads, null when it could not be read. */
export function useAddPrice(early: boolean) {
  const [price, setPrice] = useState<AddPricing | null | undefined>(undefined);
  const asked = useRef<Promise<AddPricing | null> | null>(null);

  const read = useCallback(() => {
    asked.current ??= Promise.race([
      addPricing(browserSupabase()),
      new Promise<null>((done) => setTimeout(() => done(null), PRICE_WAIT_MS)),
    ]).then((answer) => {
      setPrice(answer);
      if (!answer) asked.current = null;
      return answer;
    });
    return asked.current;
  }, []);

  useEffect(() => {
    if (early) void read();
  }, [early, read]);

  /** A box opens: the price already read, the read on its way, or a new one. */
  const ask = () => {
    if (!asked.current) setPrice(undefined);
    return read();
  };

  return { price, ask };
}
