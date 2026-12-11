import {
  BID_AMOUNTS_CENTS,
  BID_BONUS,
  bidFallMinutes,
  bidMinutes,
  mxn,
  pct,
} from "@/lib/credit-terms";
import { OFFER_NUMBERS as N } from "@/lib/offer-numbers";
import { usd } from "@/lib/platform-prices";

const pesos = (mult: number) =>
  `MX$${(N.baseMxn * mult).toLocaleString("en-US")}`;

// The page says what 🦚 Core says (MESITA-4994, Pato: "landing page must say
// the shit notion says. don't mention soon for anything."). Core's own
// sentences, trimmed of what only matters inside Mesita: § 3 Consumer
// Solutions, § 4 Restaurant Solutions, § 5 Restaurant Modules. Checkout is
// led by the waiter (MESITA-4999) and offers are what the app sells
// (MESITA-5126): three vouchers (no Welcome in the MVP, MESITA-6212), one package for
// every place (MESITA-5134, numbers from OFFER_NUMBERS), every reward credit,
// no discounts. Core's Instagram Stories is left out until
// the app pays a Story Reward. Change Core first.
//
// Three guest solutions since MESITA-6561 (Pato 2026-12-09): Global
// Discovery · Reservations Agent · Discount Credits. Pay Ahead and Gift
// Credits folded into Discount Credits, as its two ways (Buy Credits, Gift
// Credits). Bids went on in production with MESITA-6574, so Bid Credits is
// its third way and Prepaid Sales names bids (MESITA-6633); the bid numbers
// come from lib/credit-terms.ts, twins of the server's.

/** The bid amounts as words: "MX$200, MX$500 or MX$1,000". */
export const bidAmounts = (or: string) => {
  const all = BID_AMOUNTS_CENTS.map((cents) => mxn(cents));
  return `${all.slice(0, -1).join(", ")} ${or} ${all[all.length - 1]}`;
};
export const BID = {
  start: pct(BID_BONUS.start_bps),
  floor: pct(BID_BONUS.floor_bps),
  fall: bidFallMinutes(),
  hold: BID_BONUS.hold_min,
  minutes: bidMinutes(),
};

export type Solution = {
  name: string;
  body: string;
};

export const GUEST_SOLUTIONS: Solution[] = [
  {
    name: "Global Discovery",
    body: "Decide where to go out. Mesita keeps a catalog of every restaurant, café and bar in the city, built from public sources and kept up to date, so a place is there whether or not it has signed up. Browse what is near or popular, narrow by the kind of place you want, look at the map or search by name. Every place has the same profile: photos, hours, prices, reviews from around the web, and what guests nearby are viewing and liking. Places that pay to show up higher are always labeled Promoted.",
  },
  {
    name: "Reservations Agent",
    body: "Get a table without making the call. Give a date, a time and a party size, and Mesita’s voice agent phones the place, asks for the table and reports back: confirmed, other times the place offered, or a clear no. It works with any place that answers its phone, so the place needs no software and no account. Every guest gets 3 requests a month for free, and Mesita One raises that to 10.",
  },
  {
    name: "Discount Credits",
    body: `Pay ahead and eat for less. There are three ways. Buy Credits: buy credit at a place you choose and receive extra credit as a bonus; the more you buy at once, the bigger the bonus: Small ${pesos(N.smallMult)} (+${N.smallBonusBps / 100}%), Medium ${pesos(N.mediumMult)} (+${N.mediumBonusBps / 100}%) and Big ${pesos(N.bigMult)} (+${N.bigBonusBps / 100}%), the same at every place. The credit pays the bill at that place, a little at a time or all at once, and it never expires. What you paid is ready to spend right away, and the bonus arrives 3 hours later, so it always pays for a later visit. Bid Credits: offer to prepay ${bidAmounts("or")} at two or more places you pick. The first place to accept is paid, and you get that credit plus a bonus that starts at ${BID.start}, falls to ${BID.floor} over ${BID.fall} minutes and stays there for ${BID.hold} more. If no place accepts within ${BID.minutes} minutes, nothing is charged. Gift Credits: send part of your credit at one place to a friend as a link. The first signed-in guest who opens it takes the credit and spends it on the bill like any other; until someone does, you can take it back. Every reward is credit at that place; there are no discounts off the bill.`,
  },
];

// Two, not three (Core § 3): New Customers and
// Returning Customers are one result for the owner, Place Discovery; every
// voucher size is one decision, Prepaid Sales. No Welcome here (MESITA-6212).
export const PLACE_SOLUTIONS: Solution[] = [
  {
    name: "Place Discovery",
    body: "Fill more tables, with new guests and with the ones who already came. The place is in Mesita’s catalog from the first day and appears when someone nearby is looking for what it offers. Claiming the profile is free, and Premier shows it higher, always labeled Promoted. Guests who would never pick up the phone book through the agent, which reaches the place as an ordinary call. The bonus on every prepaid purchase gives a guest a reason to return, or to send a friend with a gift.",
  },
  {
    name: "Prepaid Sales",
    body: "Get paid before the meal. Guests, and above all regulars, buy credit for future visits, and the money goes straight to the place’s own account when they buy. The place repays it in meals, at its menu prices, as those guests come back. The bonus grows with the size of the purchase, so a regular has a reason to pay for many visits at once. A guest can also bid: they offer to prepay at the places they pick, and the first place to accept gets the money. The place chooses which vouchers to sell and whether to take bids, and Mesita limits how much credit it can owe at one time, so it never sells more than it can serve. There is no bank, no loan and no equity given up.",
  },
];

export const MODULES: Solution[] = [
  {
    name: "Profile",
    body: "The place’s free page in Mesita, built by AI from its Google listing, reviews and other public sources. The owner claims it and edits it; anything they edit stays the way they set it.",
  },
  {
    name: "Premier",
    body: `The paid plan that shows the place higher on Home and the Map, always marked Promoted: with Pro at ${usd("premier_pro_cents")} a year it shows up higher, and with Max at ${usd("premier_max_cents")} a year it shows up highest. Premier only orders; guests still see the place only when it matches what they asked for.`,
  },
  {
    name: "Reservations",
    body: "The voice agent that phones the place. The owner sets the number to dial or switches reservations off.",
  },
  {
    name: "Payments",
    body: "The place’s own Stripe account and the payments made through it by card, Apple Pay and Google Pay. Vouchers, bills and spending credit carry no Mesita fee; an accepted bid carries 10%. The place pays Stripe’s fee. The money goes straight to the place; Mesita never holds it.",
  },
  {
    name: "Credits",
    body: "The credit guests hold at the place. It holds the credits agreement, the outstanding balance and the limit on how much credit the place can issue.",
  },
  {
    name: "Vouchers",
    body: "The products a guest buys ahead, at the same rates at every place, set by Mesita. The place turns each offer on or off.",
  },
  {
    name: "Checkout",
    body: "Closing the bill of a visit, led by the waiter. The guest shows a QR; the waiter scans it to open the bill, types the amount and sends it, and the guest confirms it in the app. The guest’s credit pays first, and what is left is paid at the place, in cash or on its own terminal.",
  },
  {
    name: "Customers",
    body: "The list of who came, how often and what they spent. It is the place’s customer record.",
  },
];
