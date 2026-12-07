"use client";

import { useCallback, useEffect, useState } from "react";
import { isNotPartner, isPartnersOff } from "@/lib/api/partners";

// One partner list read on Me › Partners (moved from the old console's
// useConsoleRead, MESITA-6280): loading, the program off, not a partner yet
// (the list reads answer 403 not_partner: Activity hides), failed (Try
// again), or its data.

export type PartnerRead<T> =
  | { kind: "loading" }
  | { kind: "off" }
  | { kind: "not_partner" }
  | { kind: "failed" }
  | { kind: "ready"; data: T };

/** Runs `read` on mount, whenever `read` changes (a new `version`), and on
 *  retry(). `read` must be stable between versions. */
export function usePartnerRead<T>(read: () => Promise<T>) {
  const [state, setState] = useState<PartnerRead<T>>({ kind: "loading" });
  // Bumped by Try again: each value is one read.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    read().then(
      (data) => live && setState({ kind: "ready", data }),
      (err) =>
        live &&
        setState({ kind: isPartnersOff(err) ? "off" : isNotPartner(err) ? "not_partner" : "failed" }),
    );
    return () => {
      live = false;
    };
  }, [read, attempt]);

  const retry = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  return { state, retry };
}
