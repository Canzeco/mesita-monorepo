"use client";

// The business's rows of Admin › States (MESITA-3588; one list with the
// profile's rows since MESITA-7539, Pato, 2026-12-20: "all the states actually
// mention them"): Owned · Stripe Account · Commerce account · Reservations ·
// Pay Bill · Pay Bill by card · Small voucher · Big voucher · Bids. Read-only.
// Each money row is On only when a guest can use it now, and its line says
// what stops it. The admin console's tables keep PLACE_STATE_ROWS' six.
// A failed read shows "?", never a false no.

import { useEffect, useState } from "react";
import type { AdminPlace } from "../actions";
import { getPlacePayments, type PlacePayments } from "@/lib/api/payments";
import { getTeam, type TeamMember } from "@/lib/api/team";
import { listVerifications } from "@/lib/api/verifications";
import { StateRow } from "./StateRows";
import { useLanguage } from "@/i18n/useT";
import { moneyState } from "@mesita/place-profile";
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

/** Why a voucher that is switched on is still not on sale (`vouchers_paused`). */
const VOUCHERS_PAUSED: Record<string, string> = {
  stripe: "Switched on, but the Stripe Account does not take cards yet.",
  paused: "Mesita paused voucher sales for every place.",
  no_line: "Switched on, but the place has no balance limit yet.",
  limit: "Switched on, but the balance limit is full.",
  new_owner: "Switched on, but the new owner has not accepted the Commerce terms.",
  guarantor: "Switched on, but Mesita is waiting for the guarantor.",
};

/** The business's rows of the one States list (MESITA-7539). `bidsLive`:
 *  Mesita's `bids` flag. */
export function PlaceStateRows({ place, bidsLive }: { place: AdminPlace; bidsLive: boolean }) {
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
    getPlacePayments(place.id).then((r) => {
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
  const account = p?.account ?? null;
  const settings = p?.settings ?? null;
  const m = moneyPlaceStates({
    account,
    settings,
    contract: p?.contract ?? null,
    reservations: typeof place.reservations_enabled === "boolean" ? place.reservations_enabled : null,
  });
  const money = (chip: string) => chipOf(payments, chip);
  const onOff = (on: boolean) => money(on ? "On" : "Off");
  // What a guest can do here now, by the same rule every guest screen reads.
  const state = settings ? moneyState(settings, account ? { charges_enabled: account.charges_enabled } : null, null) : null;
  const charges = account?.charges_enabled === true;

  // Pay Bill: credit first, the rest at the table; a saved card only where
  // the place takes cards through Mesita.
  const payOff = settings?.admin_pay_off === true ? "Mesita paused Pay Bill here." : settings?.cash_payments === false ? "The owner switched Pay Bill off." : null;
  const payOn = settings != null && !payOff;
  const card = payOn && state?.pay === "card";
  const cardWhy = !payOn
    ? "Pay Bill is off, so no bill is opened."
    : !charges
      ? "The Stripe Account does not take cards yet."
      : "The owner switched card payments off.";

  // One voucher: its own switch, then everything that stops a sale.
  const voucher = (key: "voucher_200" | "voucher_5000") => {
    const switched = settings?.[key] === true;
    const selling = switched && state?.sell.includes(key) === true && p?.vouchers_on_sale !== false;
    const why = !switched
      ? "The owner has it switched off."
      : settings?.admin_vouchers_off
        ? "Mesita paused voucher sales here."
        : settings?.prepayments === false || settings?.stripe_payments === false
          ? "The owner switched selling off."
          : !charges
            ? "Switched on, but the Stripe Account does not take cards yet."
            : (VOUCHERS_PAUSED[p?.vouchers_paused ?? ""] ?? "Switched on, but not on sale.");
    return { on: selling, detail: selling ? "Guests can buy it here now." : why };
  };
  const small = voucher("voucher_200");
  const big = voucher("voucher_5000");

  // Bids: the owner's switch, under Mesita's launch switch.
  const takesBids = settings?.bids !== false;
  const bidsOn = settings != null && bidsLive && takesBids;
  const failed = "Couldn't read the place's payments.";
  const read = (detail: string) => (payments === null ? failed : detail);

  return (
    <>
      <StateRow name={rowName("owned")} on={owned.on} chip={chipOf(ownedRead, owned.chip)} detail={ownedDetail} />
      <StateRow name={rowName("stripe")} on={m.stripe.on} chip={money(m.stripe.chip)} detail={read(STRIPE_DETAIL[m.stripe.chip as StripeState] ?? "")} />
      <StateRow
        name="Commerce account"
        on={m.loyaltyCardsContract.on}
        chip={money(m.loyaltyCardsContract.chip)}
        detail={read("The owner's agreement with Mesita to sell credit. Separate from Stripe.")}
      />
      <StateRow name={rowName("reservations")} on={m.reservations.on} chip={m.reservations.chip} detail="Guests ask for a table on Mesita. The switch is on Profile › Reservations." />
      <StateRow
        name={rowName("cashPayments")}
        on={payOn}
        chip={onOff(payOn)}
        detail={read(payOff ?? "Guests pay the bill here with their credit. What credit does not cover is paid at the table, in cash or on the place's own terminal.")}
      />
      <StateRow
        name="Pay Bill by card"
        on={card}
        chip={onOff(card)}
        detail={read(card ? "A guest's saved card can pay what credit does not cover, through Mesita." : cardWhy)}
      />
      <StateRow name="Small voucher" on={small.on} chip={onOff(small.on)} detail={read(small.detail)} />
      <StateRow name="Big voucher" on={big.on} chip={onOff(big.on)} detail={read(big.detail)} />
      <StateRow
        name="Bids"
        on={bidsOn}
        chip={onOff(bidsOn)}
        detail={read(!bidsLive ? "Mesita has bids off for every place." : takesBids ? "Guests can bid for a table here." : "The owner switched Take bids off.")}
      />
    </>
  );
}
