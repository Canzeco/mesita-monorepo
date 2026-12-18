"use client";

// Place States (MESITA-3588): what the business decides, read-only, beside
// Profile States (what comes from Google or Mesita). The list and its words
// are docs/places/place-states.md (MESITA-3586): Owned · Stripe Account · Reservations · Credit
// Account · Pay Bill · Vouchers (MESITA-3597; Loyalty Cards and App Payments
// left, MESITA-5347; Plan and Billing left, MESITA-5423: Mesita never bills a
// place). The names are PLACE_STATE_ROWS' labels, the admin console's too
// (MESITA-5942: docs/vocabulary/state.md's words), so the two consoles never differ.
// A failed read shows "?", never a false no.

import { useEffect, useState } from "react";
import { StorefrontIcon } from "@phosphor-icons/react/dist/ssr";
import type { AdminPlace } from "../actions";
import { SectionCard } from "@/components/ui/manage";
import { getPlacePayments, type PlacePayments } from "@/lib/api/payments";
import { getTeam, type TeamMember } from "@/lib/api/team";
import { listVerifications } from "@/lib/api/verifications";
import { StateRow } from "./StateCard";
import { useLanguage } from "@/i18n/useT";
import { moneyPlaceStates, ownedChip, ownedState, PLACE_STATE_ROWS, type PlaceStateKey, type StripeState } from "./place-states";

/** A row's printed name, from the one list both consoles read. */
const rowName = (key: PlaceStateKey): string => PLACE_STATE_ROWS.find((r) => r.key === key)?.label ?? key;

type Read<T> = T | null | undefined; // undefined = reading, null = failed

const STRIPE_DETAIL: Record<StripeState, string> = {
  None: "No Stripe account yet. Pay Bill and Vouchers need one.",
  Onboarding: "Account started; the owner hasn't finished Stripe's form.",
  "In review": "Form done; Stripe is verifying the account.",
  Connected: "Takes cards and pays out to the bank.",
  "Action needed": "Takes cards; Stripe wants more details by a deadline.",
  "Payouts paused": "Takes cards; Stripe holds payouts until the bank account is fixed.",
  Restricted: "Stripe switched the account off.",
  "New owner": "The place changed owner; the new owner keeps this account or connects theirs.",
};

export function PlaceStatesCard({ place }: { place: AdminPlace }) {
  const [owner, setOwner] = useState<Read<TeamMember | false>>(undefined);
  // Claim pending (docs/places/place-states.md): a claim request Mesita has not decided yet.
  const [claims, setClaims] = useState<Read<number>>(undefined);
  const [payments, setPayments] = useState<Read<PlacePayments>>(undefined);
  const { language } = useLanguage();

  useEffect(() => {
    let alive = true;
    getTeam(place.id).then((r) => {
      if (alive) setOwner(r.ok ? (r.data.members.find((m) => m.role === "owner" && m.live) ?? false) : null);
    });
    listVerifications(place.id).then((r) => {
      if (alive) setClaims(r.ok ? r.data.pending.length : null);
    });
    getPlacePayments(place.id, language).then((r) => {
      if (alive) setPayments(r.ok ? r.data : null);
    });
    return () => {
      alive = false;
    };
  }, [place.id, language]);

  const chipOf = <T,>(v: Read<T>, chip: string) => (v === undefined ? "…" : v === null ? "?" : chip);

  // Owned (docs/places/place-states.md): Owned · Claim pending · Unclaimed. An owner seat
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
    reservations: typeof place.reservations_enabled === "boolean" ? place.reservations_enabled : null,
  });
  const money = (chip: string) => chipOf(payments, chip);

  return (
    <SectionCard icon={<StorefrontIcon size={20} />} title="Place States">
      <div className="mt-5 flex flex-col">
        <StateRow name={rowName("owned")} on={owned.on} chip={chipOf(ownedRead, owned.chip)} detail={ownedDetail} />
        <StateRow
          name={rowName("stripe")}
          on={m.stripe.on}
          chip={money(m.stripe.chip)}
          detail={payments === null ? "Couldn't read the Stripe Account." : STRIPE_DETAIL[m.stripe.chip as StripeState] ?? ""}
        />
        <StateRow
          name={rowName("reservations")}
          on={m.reservations.on}
          chip={m.reservations.chip}
          detail="Takes bookings through Mesita. Staff switch it in Settings."
        />
        <StateRow
          name={rowName("loyaltyCardsContract")}
          on={m.loyaltyCardsContract.on}
          chip={money(m.loyaltyCardsContract.chip)}
          detail="The owner's agreement with Mesita to sell credits (vouchers). Separate from Stripe."
        />
        <StateRow
          name={rowName("cashPayments")}
          on={m.cashPayments.on}
          chip={money(m.cashPayments.chip)}
          detail="Guests pay their bill here with Mesita. Needs the owner's switch on and Mesita not pausing it."
        />
        <StateRow
          name={rowName("mesitaPrepayments")}
          on={m.mesitaPrepayments.on}
          chip={money(m.mesitaPrepayments.chip)}
          detail="Guests can buy vouchers here now. Needs a voucher switched on and the Stripe Account taking cards."
        />
      </div>
    </SectionCard>
  );
}
