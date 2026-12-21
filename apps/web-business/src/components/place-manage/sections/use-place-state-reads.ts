"use client";

// The three reads behind the business's states (MESITA-3588): who owns the
// place, the claims that wait, and its payments. Admin › States' list and
// its Lifecycle (MESITA-7564) read the same ones, so the two never disagree.

import { useEffect, useState } from "react";
import { getPlacePayments, type PlacePayments } from "@/lib/api/payments";
import { getTeam, type TeamMember } from "@/lib/api/team";
import { listVerifications } from "@/lib/api/verifications";
import { useLanguage } from "@/i18n/useT";

/** `undefined` = still reading, `null` = the read failed (shown "?", never a false no). */
export type Read<T> = T | null | undefined;

export type PlaceStateReads = {
  /** The live owner, `false` for none. */
  owner: Read<TeamMember | false>;
  /** Claim requests Mesita has not decided yet. */
  claims: Read<number>;
  payments: Read<PlacePayments>;
};

export function usePlaceStateReads(placeId: string): PlaceStateReads {
  const [owner, setOwner] = useState<Read<TeamMember | false>>(undefined);
  const [claims, setClaims] = useState<Read<number>>(undefined);
  const [payments, setPayments] = useState<Read<PlacePayments>>(undefined);
  const { language } = useLanguage();

  useEffect(() => {
    let alive = true;
    getTeam(placeId).then((r) => {
      if (alive) setOwner(r.ok ? (r.data.members.find((m) => m.role === "owner" && m.live) ?? false) : null);
    });
    listVerifications(placeId).then((r) => {
      if (alive) setClaims(r.ok ? r.data.pending.length : null);
    });
    getPlacePayments(placeId).then((r) => {
      if (alive) setPayments(r.ok ? r.data : null);
    });
    return () => {
      alive = false;
    };
  }, [placeId, language]);

  return { owner, claims, payments };
}
