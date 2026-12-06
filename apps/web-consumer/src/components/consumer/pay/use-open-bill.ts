"use client";

import { useEffect, useState } from "react";
import { apiGetPayCode, billNeedsGuest, clockSkew, type GuestBill } from "@/lib/api/pay-bill";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";

/** The guest's one open bill and the server's clock (MESITA-4823): read when
 *  the screen opens and again whenever the app comes back to the front.
 *  `bill`: undefined = not read yet; a failed read is null (the QR screen
 *  reads it again). `skew`: the read's server_time minus this device's clock
 *  (MESITA-6053), null until a read carries one, so a countdown is the
 *  server's, never the device's alone. */
export function useOpenBill(on = true): { bill: GuestBill | null | undefined; skew: number | null } {
  const getSupabase = useLazyBrowserSupabase();
  const [bill, setBill] = useState<GuestBill | null | undefined>(undefined);
  const [skew, setSkew] = useState<number | null>(null);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    const read = () => {
      const sent = Date.now();
      void apiGetPayCode(getSupabase())
        .then((r) => {
          if (!alive) return;
          const k = clockSkew(r.server_time, Math.round((sent + Date.now()) / 2));
          if (k !== null) setSkew(k);
          setBill(billNeedsGuest(r.bill) ? r.bill : null);
        })
        .catch(() => {
          if (alive) setBill((b) => b ?? null);
        });
    };
    read();
    const onVisible = () => {
      if (document.visibilityState === "visible") read();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [on, getSupabase]);
  return { bill, skew };
}
