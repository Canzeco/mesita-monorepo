// Place States (Pato, 2026-11-09, MESITA-3588; the list is docs/places/place-states.md,
// MESITA-3586): what the BUSINESS decides, beside Profile States (what comes
// from Google or Mesita). ONE calculation, read by Business › Admin's Place
// States card and by the admin console's Manage Multiple and Manage Single
// tables (MESITA-3595), so the two apps can never disagree.
//
// The money states read moneyState, the same helper Business › Payments and
// the guest's place screen read. Inputs are structural: Business passes its
// Payments read for one place, the admin console the same facts its place
// list ships per row.
//
// The row labels are docs/vocabulary/state.md's words (MESITA-5942): Commerce (it read
// Credit Account until MESITA-7372), Pay Bill and Vouchers. The row keys keep their older names
// (loyaltyCardsContract, cashPayments, mesitaPrepayments): they are wire and
// filter keys, never printed.

import { moneyState, type MoneySettings } from "../money-state";

/** Stripe Account (docs/places/place-states.md; was "Place Stripe"): eight values, all from the account Stripe last
 *  reported but New owner, who has not confirmed it yet (MESITA-7108). Pay Bill and Vouchers work in Connected, Action needed and
 *  Payouts paused. */
export type StripeState =
  | "None"
  | "Onboarding"
  | "In review"
  | "Connected"
  | "Action needed"
  | "Payouts paused"
  | "Restricted"
  | "New owner";

export type StripeStageKey =
  | "none"
  | "onboarding"
  | "in_review"
  | "connected"
  | "action_needed"
  | "payouts_paused"
  | "confirm"
  | "restricted";

const STAGE: Record<StripeStageKey, StripeState> = {
  none: "None",
  onboarding: "Onboarding",
  in_review: "In review",
  connected: "Connected",
  action_needed: "Action needed",
  payouts_paused: "Payouts paused",
  confirm: "New owner",
  restricted: "Restricted",
};

/** The account as the server's accountView shapes it. */
export type PlaceStatesAccount = {
  state: "none" | "onboarding" | "ready" | "restricted" | "confirm";
  stage?: StripeStageKey;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  details_submitted: boolean;
  requirements_due: number;
};

export function stripeState(a: PlaceStatesAccount | null): StripeState {
  if (a?.stage) return STAGE[a.stage];
  if (!a || a.state === "none") return "None";
  if (a.state === "restricted") return "Restricted";
  if (a.state === "confirm") return "New owner";
  if (!a.details_submitted) return "Onboarding";
  if (!a.charges_enabled) return "In review";
  if (!a.payouts_enabled) return "Payouts paused";
  if (a.requirements_due > 0) return "Action needed";
  return "Connected";
}

/** The owner's switches as settingsFromRow shapes them. */
export type PlaceStatesSettings = MoneySettings;

export type PlaceStatesInput = {
  account: PlaceStatesAccount | null;
  settings: PlaceStatesSettings | null;
  contract: { signed: boolean } | null;
  reservations: boolean | null;
};

/** One row's value: `on` lights the chip, `chip` is what it reads. */
export type PlaceStateValue = { on: boolean; chip: string };

export type MoneyPlaceStates = {
  stripe: PlaceStateValue;
  reservations: PlaceStateValue;
  loyaltyCardsContract: PlaceStateValue;
  cashPayments: PlaceStateValue;
  mesitaPrepayments: PlaceStateValue;
};

const onOff = (on: boolean): PlaceStateValue => ({ on, chip: on ? "On" : "Off" });

export function moneyPlaceStates(i: PlaceStatesInput): MoneyPlaceStates {
  const s = i.settings;
  const money = s
    ? moneyState(
        s,
        i.account ? { charges_enabled: i.account.charges_enabled } : null,
        null,
      )
    : null;
  const stripe = stripeState(i.account);
  return {
    stripe: { on: stripe === "Connected", chip: stripe },
    reservations: i.reservations == null ? { on: false, chip: "?" } : onOff(i.reservations),
    loyaltyCardsContract: i.contract
      ? { on: i.contract.signed, chip: i.contract.signed ? "Signed" : "Not signed" }
      : { on: false, chip: "?" },
    // Pay Bill: the owner's switch (MESITA-3589; no waiter code since MESITA-5464).
    cashPayments: onOff(money?.cash === true),
    mesitaPrepayments: onOff((money?.sell.length ?? 0) > 0),
  };
}

/** Owned (docs/places/place-states.md): three values. `owned` = a live owner seat (MESITA-3158:
 *  claimed and verified); `pending` = no owner yet, but someone asked to
 *  claim it and Mesita has not decided (a pending verification request,
 *  MESITA-3127); `unclaimed` = neither. */
export type OwnedState = "owned" | "pending" | "unclaimed";

const OWNED_CHIP: Record<OwnedState, string> = {
  owned: "Owned",
  pending: "Claim pending",
  unclaimed: "Unclaimed",
};

/** An owner wins over a pending request. */
export function ownedState(hasOwner: boolean, hasPendingClaim: boolean): OwnedState {
  return hasOwner ? "owned" : hasPendingClaim ? "pending" : "unclaimed";
}

export function ownedChip(owned: OwnedState): PlaceStateValue {
  return { on: owned === "owned", chip: OWNED_CHIP[owned] };
}

/** The Place States rows of docs/places/place-states.md, in the order both apps print them. */
export const PLACE_STATE_ROWS = [
  { key: "owned", label: "Owned" },
  // MESITA-5423: Plan and Billing left the list: Mesita never bills a place
  // (no plan, no fee invoice); a place's Premier is the Profile's Premier.
  { key: "stripe", label: "Stripe Account" },
  { key: "reservations", label: "Reservations" },
  // MESITA-5347: Loyalty Cards (Cashback, off since MESITA-5145) and App
  // Payments (card bill pay, gone since MESITA-4708) left the list.
  // MESITA-5942: the labels follow docs/vocabulary/state.md; the keys stay.
  // MESITA-7372 (Pato, 2026-12-18: "credit account doesn't exist"): the row is
  // the place's Commerce account, Signed once its agreement is signed.
  { key: "loyaltyCardsContract", label: "Commerce" },
  { key: "cashPayments", label: "Pay Bill" },
  { key: "mesitaPrepayments", label: "Vouchers" },
] as const;

export type PlaceStateKey = (typeof PLACE_STATE_ROWS)[number]["key"];
