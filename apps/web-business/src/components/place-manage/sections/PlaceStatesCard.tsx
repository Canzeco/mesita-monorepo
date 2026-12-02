"use client";

// Place States (MESITA-3588): what the business decides, read-only, beside
// Profile States (what comes from Google or Mesita). The list and its words
// are Main §10 (MESITA-3586): Owned · Stripe · Reservations · Credits
// Agreement · Cash Payments · Prepayments (MESITA-3597; Loyalty Cards and App
// Payments left, MESITA-5347; Plan and Billing left, MESITA-5423: Mesita
// never bills a place).
// A failed read shows "?", never a false no.

import { useEffect, useState } from "react";
import { StorefrontIcon } from "@phosphor-icons/react/dist/ssr";
import type { AdminPlace } from "../actions";
import { SectionCard } from "@/components/ui/manage";
import { getPlacePayments, getTeam, listVerifications, type PlacePayments, type TeamMember } from "@/lib/business-api";
import { StateRow } from "./StateCard";
import { moneyPlaceStates, ownedChip, ownedState, type StripeState } from "./place-states";

type Read<T> = T | null | undefined; // undefined = reading, null = failed

const STRIPE_DETAIL: Record<StripeState, string> = {
  None: "No Stripe account yet. App Payments and Prepayments need one.",
  Onboarding: "Account started; the owner hasn't finished Stripe's form.",
  "In review": "Form done; Stripe is verifying the account.",
  Connected: "Takes cards and pays out to the bank.",
  "Action needed": "Takes cards; Stripe wants more details by a deadline.",
  "Payouts paused": "Takes cards; Stripe holds payouts until the bank account is fixed.",
  Restricted: "Stripe switched the account off.",
};

export function PlaceStatesCard({ place }: { place: AdminPlace }) {
  const [owner, setOwner] = useState<Read<TeamMember | false>>(undefined);
  // Claim pending (Main §10): a claim request Mesita has not decided yet.
  const [claims, setClaims] = useState<Read<number>>(undefined);
  const [payments, setPayments] = useState<Read<PlacePayments>>(undefined);

  useEffect(() => {
    let alive = true;
    getTeam(place.id).then((r) => {
      if (alive) setOwner(r.ok ? (r.data.members.find((m) => m.role === "owner" && m.live) ?? false) : null);
    });
    listVerifications(place.id).then((r) => {
      if (alive) setClaims(r.ok ? r.data.pending.length : null);
    });
    getPlacePayments(place.id).then((r) => {
      if (alive) setPayments(r.ok ? r.data : null);
    });
    return () => {
      alive = false;
    };
  }, [place.id]);

  const chipOf = <T,>(v: Read<T>, chip: string) => (v === undefined ? "…" : v === null ? "?" : chip);

  // Owned (Main §10): Owned · Claim pending · Unclaimed. An owner seat
  // (MESITA-3158) wins over a pending claim, so the claims read only
  // matters while there is no owner.
  const ownedRead: Read<true> = owner
    ? true
    : owner === null || claims === null
      ? null
      : owner === undefined || claims === undefined
        ? undefined
        : true;
  const owned = ownedChip(ownedState(Boolean(owner), (claims ?? 0) > 0));
  const ownedDetail =
    ownedRead === undefined
      ? "Reading who runs this place…"
      : ownedRead === null
        ? "Couldn't read who runs this place."
        : owner
          ? `Claimed and verified: ${owner.name ?? owner.email ?? "an owner"} owns it.`
          : owned.chip === "Claim pending"
            ? "Someone asked to claim this place; Mesita hasn't decided yet."
            : "Nobody has claimed and verified this place.";

  const p = payments ?? null;
  const m = moneyPlaceStates({
    account: p?.account ?? null,
    settings: p?.settings ?? null,
    contract: p?.contract ?? null,
    codeSet: p?.code_set === true,
    reservations: typeof place.reservations_enabled === "boolean" ? place.reservations_enabled : null,
  });
  const money = (chip: string) => chipOf(payments, chip);

  return (
    <SectionCard icon={<StorefrontIcon size={20} />} title="Place States">
      <div className="mt-5 flex flex-col">
        <StateRow name="Owned" on={owned.on} chip={chipOf(ownedRead, owned.chip)} detail={ownedDetail} />
        <StateRow
          name="Stripe Account"
          on={m.stripe.on}
          chip={money(m.stripe.chip)}
          detail={payments === null ? "Couldn't read the Stripe Account." : STRIPE_DETAIL[m.stripe.chip as StripeState] ?? ""}
        />
        <StateRow
          name="Reservations"
          on={m.reservations.on}
          chip={m.reservations.chip}
          detail="Takes bookings through Mesita. Staff switch it in Settings."
        />
        <StateRow
          name="Credits Agreement"
          on={m.loyaltyCardsContract.on}
          chip={money(m.loyaltyCardsContract.chip)}
          detail="The owner's agreement with Mesita to sell credits (vouchers). Separate from Stripe."
        />
        <StateRow
          name="Cash Payments"
          on={m.cashPayments.on}
          chip={money(m.cashPayments.chip)}
          detail="Staff confirm a bill paid in cash or on the place's own terminal. Needs the switch and the waiter's code."
        />
        <StateRow
          name="Prepayments"
          on={m.mesitaPrepayments.on}
          chip={money(m.mesitaPrepayments.chip)}
          detail="Guests can buy prepaid vouchers here now. Needs a voucher switched on and the Stripe Account taking cards."
        />
      </div>
    </SectionCard>
  );
}
