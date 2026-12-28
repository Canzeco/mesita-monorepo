// A place's states, by box (Pato, 2026-12-22, MESITA-7691: "express that
// taxonomy and lifecycle somehow in the business console admin page").
//
// A place is a box that holds smaller boxes: Place, Profile, Team, Premier
// and Commerce (capacity sits inside Commerce). Every state belongs to one
// box and is one of three kinds:
//
//   life cycle  one value at a time, out of a short ordered list
//   switch      On or Off, nothing else
//   fact        a word, a number or a date that only describes
//
// ONE calculation, read by Business › Admin › States on the web and on the
// phone, so the two never disagree (docs/places/place-states.md). It is
// pure: the callers pass what they read, and a read that is still running
// (`undefined`) says "…", one that failed (`null`) says "?", never a false
// no. The words are staff's; stored names, wire keys and Edge Function names
// keep theirs.

import { moneyState, type MoneySettings, type StandardVoucherKey } from "../money-state";
import { moneyLabel } from "./money";
import { ownedState, stripeState, type PlaceStatesAccount, type StripeState } from "./place-states";

/** `undefined` = still reading, `null` = the read failed. */
export type BoxRead<T> = T | null | undefined;

export type StateKind = "life cycle" | "switch" | "fact";

/** How each kind is printed beside a state's name. */
export const STATE_KIND_LABEL: Record<StateKind, string> = {
  "life cycle": "Life cycle",
  switch: "Switch",
  fact: "Fact",
};

/** One value of a life cycle: its word and what it means. */
export type StateValue = { key: string; label: string; line: string };

export type BoxState = {
  key: string;
  name: string;
  kind: StateKind;
  /** What it reads now: a value's word, On or Off, an amount, a date, "…" or "?". */
  chip: string;
  /** Lights the chip: the good or the reached value. */
  on: boolean;
  detail: string;
  /** A life cycle's values, in order. */
  values?: StateValue[];
  /** The value it is on; null while reading or when the read failed. */
  now?: string | null;
};

export type BoxKey = "place" | "profile" | "team" | "premier" | "commerce";

export type PlaceBox = { key: BoxKey; title: string; line: string; states: BoxState[] };

/** What the place row carries. */
export type PlaceBoxesPlace = {
  /** `places.status`: building, active, paused or archived. */
  state: string | null;
  /** `places.content_status`: generating, ready or failed. */
  content_state: string | null;
  /** Google's word: OPERATIONAL, CLOSED_TEMPORARILY, CLOSED_PERMANENTLY. */
  business_state: string | null;
  business_state_at: string | null;
  /** A build completed at least once. */
  built: boolean;
  built_at: string | null;
  premier_tier: number | null;
  reservations: boolean | null;
};

export type PlaceBoxesPayments = {
  account: PlaceStatesAccount | null;
  settings: (MoneySettings & { bids?: boolean }) | null;
  contract: { signed: boolean; signed_at?: string | null } | null;
  vouchers_on_sale?: boolean;
  vouchers_paused?: string | null;
  /** Room left under the place's capacity; null when it has none or it is unknown. */
  room_cents: number | null;
  currency: string;
};

export type PlaceBoxesInput = {
  place: PlaceBoxesPlace;
  /** The live owner, `false` for none. */
  owner: BoxRead<{ name: string | null } | false>;
  /** Claim requests Mesita has not decided yet. */
  claims: BoxRead<number>;
  payments: BoxRead<PlaceBoxesPayments>;
  /** Mesita's `bids` flag. */
  bidsLive: boolean;
};

// ── The values ─────────────────────────────────────────────────────────────

/** The Place life cycle's words. Every screen that names a place's state
 *  reads them from here: Business › Admin and the admin console's tables
 *  (MESITA-7698). */
export const PLACE_WORD = { new: "New", live: "Live", hidden: "Hidden", deleted: "Deleted" } as const;

/** The Profile life cycle's words. */
export const PROFILE_WORD = { basic: "Basic", full: "Full" } as const;

/** A build runs on a place that is already live: the Build life cycle's
 *  Running, said where one word stands for the whole place. */
export const BUILD_RUNNING = "Build running";

/** The two staff buttons that move a place between Live and Hidden. They say
 *  what they do to the state (decision, MESITA-7698: they read Enable and
 *  Disable while the state read Disabled). The wire keeps `listed`. */
export const PLACE_VERB = {
  show: { label: "Show", doing: "Showing…", line: "Guests find the place everywhere." },
  hide: { label: "Hide", doing: "Hiding…", line: "Hides the place from guests at once. Nothing is deleted." },
} as const;

export const PLACE_VALUES: StateValue[] = [
  { key: "new", label: PLACE_WORD.new, line: "Its first build runs. Guests cannot see it yet." },
  { key: "live", label: PLACE_WORD.live, line: "Guests see it." },
  { key: "hidden", label: PLACE_WORD.hidden, line: "Switched off by Mesita, or because Google said it closed." },
  { key: "deleted", label: PLACE_WORD.deleted, line: "Removed for good." },
];

export const PROFILE_VALUES: StateValue[] = [
  { key: "basic", label: PROFILE_WORD.basic, line: "Only what Create read from Google." },
  { key: "full", label: PROFILE_WORD.full, line: "A build completed: links, reviews, photos and Mesita's own words." },
];

export const BUILD_VALUES: StateValue[] = [
  { key: "idle", label: "Idle", line: "No build is running." },
  { key: "running", label: "Running", line: "A build is running. Nothing is saved until it ends." },
  { key: "failed", label: "Failed", line: "The last build died and none has completed." },
];

export const OWNER_VALUES: StateValue[] = [
  { key: "unclaimed", label: "Unclaimed", line: "Nobody has claimed it." },
  { key: "pending", label: "Claim pending", line: "Someone asked; Mesita decides." },
  { key: "owned", label: "Owned", line: "Claimed and verified." },
];

export const PREMIER_VALUES: StateValue[] = [
  { key: "free", label: "Free", line: "Ranked like any place." },
  { key: "premier", label: "Premier", line: "A paid year: guests see its Premier tag." },
];

export const COMMERCE_VALUES: StateValue[] = [
  { key: "none", label: "None", line: "No Merchant account: the owner has not signed." },
  { key: "setup", label: "Setup", line: "Signed. Stripe, Prepaid capacity or a voucher is still missing." },
  { key: "selling", label: "Selling", line: "Guests can buy its credit." },
  { key: "blocked", label: "Blocked", line: "It is set up and something stops the sale." },
];

/** Each thing a guest can use at the place: its owner's switch, then what stops it. */
export const PRODUCT_VALUES: StateValue[] = [
  { key: "off", label: "Off", line: "The owner has it switched off." },
  { key: "stopped", label: "Stopped", line: "Switched on, and something else stops it." },
  { key: "on", label: "On", line: "A guest can use it now." },
];

/** What Stripe last said about the account, in one line each. */
export const STRIPE_LINE: Record<StripeState, string> = {
  None: "No Stripe account yet. Card pay and vouchers need one.",
  Onboarding: "Account started; the owner hasn't finished Stripe's form.",
  "In review": "Form done; Stripe is verifying the account.",
  Connected: "Takes cards and pays out to the bank.",
  "Action needed": "Takes cards; Stripe wants more details by a deadline.",
  "Payouts paused": "Takes cards; Stripe holds payouts until the bank account is fixed.",
  Restricted: "Stripe switched the account off.",
  "New owner": "The place changed owner; the new owner keeps this account or connects theirs.",
};

/** Why a voucher that is switched on is still not on sale (`vouchers_paused`). */
export const VOUCHERS_STOPPED: Record<string, string> = {
  stripe: "Switched on, but the Stripe Account does not take cards yet.",
  paused: "Mesita paused voucher sales for every place.",
  no_line: "Switched on, but the place has no Prepaid capacity yet.",
  limit: "Switched on, but its Prepaid capacity is full.",
  new_owner: "Switched on, but the new owner has not accepted the Merchant terms.",
  guarantor: "Switched on, but Mesita is waiting for the guarantor.",
};

// ── The pieces ─────────────────────────────────────────────────────────────

const READING = "…";
const FAILED = "?";

const day = (iso: string | null | undefined): string | null =>
  typeof iso === "string" && iso.trim() !== "" ? iso.slice(0, 10) : null;

/** A life cycle on one of its values, or with no value known. */
function cycle(
  key: string,
  name: string,
  values: StateValue[],
  now: BoxRead<string>,
  on: (now: string) => boolean,
  detail?: string | null,
): BoxState {
  const at = now == null ? undefined : values.find((v) => v.key === now);
  return {
    key,
    name,
    kind: "life cycle",
    chip: now === undefined ? READING : at ? at.label : FAILED,
    on: at ? on(at.key) : false,
    detail: detail ?? at?.line ?? (now === undefined ? "Reading…" : "Couldn't read it."),
    values,
    now: at ? at.key : null,
  };
}

/** `places.status` as the Place life cycle's value. */
export function placeValue(state: string | null): string | null {
  return state === "building"
    ? "new"
    : state === "active"
      ? "live"
      : state === "paused"
        ? "hidden"
        : state === "archived"
          ? "deleted"
          : null;
}

/** Google's business status as staff's word. */
export function googleStatus(businessState: string | null): "Trading" | "On break" | "Shut down" | "Unknown" {
  return businessState === "OPERATIONAL"
    ? "Trading"
    : businessState === "CLOSED_TEMPORARILY"
      ? "On break"
      : businessState === "CLOSED_PERMANENTLY"
        ? "Shut down"
        : "Unknown";
}

/** The Commerce life cycle's value, from the place's payments read. */
export function commerceValue(p: PlaceBoxesPayments): "none" | "setup" | "selling" | "blocked" {
  const signed = p.contract?.signed === true;
  if (!signed) return "none";
  if (p.vouchers_on_sale === true) return "selling";
  // Blocked: set up once, and a new owner, the guarantor, Mesita or a full
  // capacity now stops the sale. Anything else is still being set up.
  return ["new_owner", "guarantor", "paused", "limit"].includes(p.vouchers_paused ?? "") ? "blocked" : "setup";
}

// ── The boxes ──────────────────────────────────────────────────────────────

export function placeBoxes(i: PlaceBoxesInput): PlaceBox[] {
  const { place } = i;

  // Place
  const at = placeValue(place.state);
  const google = googleStatus(place.business_state);
  const seen = day(place.business_state_at);
  const seenNote = seen ? ` (Google said so on ${seen})` : "";
  const googleDetail =
    google === "Unknown"
      ? "Google has not reported a status for this listing yet."
      : google === "Trading"
        ? `Open and trading${seenNote}.`
        : google === "On break"
          ? `Closed for now${seenNote}: a refurb or a seasonal break. That hid the place; trading again does not show it, a person does.`
          : `Closed for good${seenNote}. That hid the place.`;

  const placeBox: PlaceBox = {
    key: "place",
    title: "Place",
    line: "Whether guests can reach it.",
    states: [
      cycle(
        "place",
        "Place",
        PLACE_VALUES,
        at,
        (v) => v === "live",
        at === "hidden" ? `Guests cannot see it. ${PLACE_VERB.show.label} makes it Live again; a place Mesita closed reads Hidden too.` : null,
      ),
      { key: "google", name: "Google status", kind: "fact", chip: google, on: google === "Trading", detail: googleDetail },
      {
        key: "reservations",
        name: "Reservations",
        kind: "switch",
        chip: place.reservations == null ? FAILED : place.reservations ? "On" : "Off",
        on: place.reservations === true,
        detail: "Guests ask for a table on Mesita. The switch is on Profile › Reservations.",
      },
    ],
  };

  // Profile
  const builtOn = day(place.built_at);
  const build = place.content_state === "generating" ? "running" : place.content_state === "failed" ? "failed" : "idle";
  const profileBox: PlaceBox = {
    key: "profile",
    title: "Profile",
    line: "What guests read about it, and the build that writes it.",
    states: [
      cycle(
        "profile",
        "Profile",
        PROFILE_VALUES,
        place.built ? "full" : "basic",
        (v) => v === "full",
        place.built ? null : "No build has completed: the place shows what Create read from Google. Rebuild runs it again.",
      ),
      cycle("build", "Build", BUILD_VALUES, build, (v) => v === "running"),
      {
        key: "built_on",
        name: "Built on",
        kind: "fact",
        chip: builtOn ?? "Never",
        on: builtOn != null,
        detail: builtOn ? "The day the last build completed." : "No build has completed yet.",
      },
    ],
  };

  // Team
  const ownerRead: BoxRead<string> =
    i.owner === null || (i.owner === false && i.claims === null)
      ? null
      : i.owner === undefined || (i.owner === false && i.claims === undefined)
        ? undefined
        : ownedState(Boolean(i.owner), (i.claims ?? 0) > 0);
  const ownerDetail =
    ownerRead === undefined
      ? "Reading who runs this place…"
      : ownerRead === null
        ? "Couldn't read who runs this place."
        : i.owner
          ? `Claimed and verified: ${i.owner.name ?? "an owner"} owns it.`
          : ownerRead === "pending"
            ? "Someone asked to claim this place; Mesita hasn't decided yet."
            : "Nobody has claimed and verified this place.";
  const teamBox: PlaceBox = {
    key: "team",
    title: "Team",
    line: "Who runs it.",
    states: [cycle("owner", "Owner", OWNER_VALUES, ownerRead, (v) => v === "owned", ownerDetail)],
  };

  // Premier
  const tier = place.premier_tier;
  const premierBox: PlaceBox = {
    key: "premier",
    title: "Premier",
    line: "The one paid mark.",
    states: [
      cycle(
        "premier",
        "Premier",
        PREMIER_VALUES,
        tier == null ? null : tier > 0 ? "premier" : "free",
        (v) => v === "premier",
        tier == null
          ? "Couldn't read Premier."
          : tier > 0
            ? "Guests see its Premier tag. Who paid is on the Premier page."
            : "Not Premier. Anyone can buy it a year of Premier.",
      ),
    ],
  };

  // Commerce
  const p = i.payments;
  const read = <T,>(ok: T): T | string => (p === undefined ? READING : p === null ? FAILED : ok);
  const failedLine = "Couldn't read the place's payments.";
  const line = (ok: string): string => (p === undefined ? "Reading…" : p === null ? failedLine : ok);

  const settings = p?.settings ?? null;
  const account = p?.account ?? null;
  const charges = account?.charges_enabled === true;
  const money = settings ? moneyState(settings, account ? { charges_enabled: account.charges_enabled } : null, null) : null;
  const stripe = stripeState(account);
  const commerceNow = p ? commerceValue(p) : null;
  const commerceWhy =
    p && commerceNow === "blocked"
      ? (VOUCHERS_STOPPED[p.vouchers_paused ?? ""] ?? null)
      : p && commerceNow === "setup"
        ? (VOUCHERS_STOPPED[p.vouchers_paused ?? ""] ?? "Signed, and not selling yet.")
        : null;
  const signedOn = day(p?.contract?.signed_at);
  const signed = p?.contract?.signed === true;

  /** One thing a guest can use: its owner's switch, then what stops it. */
  const product = (key: string, name: string, now: "off" | "stopped" | "on", why: string): BoxState =>
    cycle(key, name, PRODUCT_VALUES, p === undefined ? undefined : p === null || !settings ? null : now, (v) => v === "on", line(why));

  const payOwnerOff = settings?.cash_payments === false;
  const payStopped = settings?.admin_pay_off === true;
  const payOn = settings != null && !payOwnerOff && !payStopped;
  const cardOwnerOff = settings?.pay_cards === false;
  const cardOn = payOn && money?.pay === "card";

  const voucher = (key: StandardVoucherKey, name: string): BoxState => {
    const ownerOn = settings?.[key] === true && settings?.prepayments !== false && settings?.stripe_payments !== false;
    const selling = ownerOn && money?.sell.includes(key) === true && p?.vouchers_on_sale !== false;
    const why = settings?.[key] !== true
      ? "The owner has it switched off."
      : !ownerOn
        ? "The owner switched selling off."
        : selling
          ? "Guests can buy it here now."
          : settings?.admin_vouchers_off
            ? "Mesita paused voucher sales here."
            : !charges
              ? VOUCHERS_STOPPED.stripe
              : (VOUCHERS_STOPPED[p?.vouchers_paused ?? ""] ?? "Switched on, but not on sale.");
    return product(key, name, !ownerOn ? "off" : selling ? "on" : "stopped", why);
  };

  const takesBids = settings?.bids !== false;

  const commerceBox: PlaceBox = {
    key: "commerce",
    title: "Commerce",
    line: "The owner's agreement with Mesita to sell credit, and what guests can use here.",
    states: [
      cycle("commerce", "Commerce", COMMERCE_VALUES, p === undefined ? undefined : commerceNow, (v) => v === "selling", p ? commerceWhy : line("")),
      {
        key: "signed_on",
        name: "Signed on",
        kind: "fact",
        chip: String(read(signed ? (signedOn ?? "Signed") : "Not signed")),
        on: signed,
        detail: line(signed ? "The owner accepted the Merchant terms." : "The owner has not accepted the Merchant terms."),
      },
      {
        key: "stripe",
        name: "Stripe Account",
        kind: "fact",
        chip: String(read(stripe)),
        on: p != null && stripe === "Connected",
        detail: line(STRIPE_LINE[stripe]),
      },
      {
        key: "capacity",
        name: "Prepaid capacity",
        kind: "fact",
        chip: String(read(p?.room_cents != null ? moneyLabel(p.room_cents, p.currency) : "None")),
        on: (p?.room_cents ?? 0) > 0,
        detail: line(
          p?.room_cents != null
            ? "The credit the place can still sell before its Prepaid capacity is full."
            : "No Prepaid capacity yet: the owner requests it and Mesita approves it.",
        ),
      },
      product(
        "pay_bill",
        "Pay Bill",
        payOwnerOff ? "off" : payStopped ? "stopped" : "on",
        payOwnerOff
          ? "The owner switched Pay Bill off."
          : payStopped
            ? "Mesita paused Pay Bill here."
            : "Guests pay the bill here with their credit. What credit does not cover is paid at the table.",
      ),
      product(
        "card_pay",
        "Card pay",
        cardOwnerOff ? "off" : cardOn ? "on" : "stopped",
        cardOwnerOff
          ? "The owner switched card payments off."
          : cardOn
            ? "A guest's saved card can pay what credit does not cover, through Mesita."
            : !payOn
              ? "Pay Bill is not on, so no bill is opened."
              : "The Stripe Account does not take cards yet.",
      ),
      voucher("voucher_200", "Small voucher"),
      voucher("voucher_1000", "Medium voucher"),
      voucher("voucher_5000", "Big voucher"),
      product(
        "bids",
        "Bids",
        !takesBids ? "off" : i.bidsLive ? "on" : "stopped",
        !takesBids ? "The owner switched Take bids off." : i.bidsLive ? "Guests can bid for a table here." : "Mesita has bids off for every place.",
      ),
    ],
  };

  return [placeBox, profileBox, teamBox, premierBox, commerceBox];
}
