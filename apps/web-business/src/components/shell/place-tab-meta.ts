// Each place page's name and icon (MESITA-3151: "standardize design across
// pages"). The side menu and the page header read the same entry. The
// page's one line is in the catalogs, `tabs.<tab>` (MESITA-5832), so it reads
// in the owner's language while the name stays English.

import type { Icon } from "@phosphor-icons/react";
import {
  BankIcon,
  CalendarCheckIcon,
  ChartBarIcon,
  CreditCardIcon,
  EyeIcon,
  GearIcon,
  HeartIcon,
  ReceiptIcon,
  SlidersHorizontalIcon,
  GiftIcon,
  HandCoinsIcon,
  MegaphoneIcon,
  ShieldCheckIcon,
  StorefrontIcon,
  CurrencyDollarIcon,
  TicketIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react/dist/ssr";
import type { PlaceTab } from "@/lib/routes";
import { word } from "@/i18n/word";

/** Activity, the one menu row and page title over MONITOR_TABS (MESITA-7147);
 *  the icon is the Commerce banner's that leads here. */
export const ACTIVITY_META: { label: string; icon: Icon } = { get label() { return word("tabs.label.activity"); }, icon: ChartBarIcon };

// Discounts left with the discount product (MESITA-3299). Activity's pills
// are Customers · Views · Likes · Reservations · Visits · Vouchers · Gifts · Payouts, plain
// linked lists with no charts (MESITA-4538, MESITA-4732). General wears the gear (Pato,
// MESITA-4534: "general icon must be a gear").
export const PLACE_TAB_META: Record<PlaceTab, { label: string; icon: Icon }> = {
  views: { get label() { return word("common.label.views"); }, icon: EyeIcon },
  // Apart from Views (Pato, MESITA-7262).
  likes: { get label() { return word("tabs.label.likes"); }, icon: HeartIcon },
  // The tables booked through Mesita (Pato, MESITA-7413).
  bookings: { get label() { return word("tabs.label.reservations"); }, icon: CalendarCheckIcon },
  // A receipt, not footprints (Pato, MESITA-4682: "it should express it's
  // financial"): each bill and how it was paid.
  visits: { get label() { return word("common.label.visits"); }, icon: ReceiptIcon },
  vouchers: { get label() { return word("common.label.vouchers"); }, icon: TicketIcon },
  // Bids (MESITA-6544): guests offer to pay now for credits; a hand of coins.
  bids: { get label() { return word("tabs.label.bids"); }, icon: HandCoinsIcon },
  // Activity's Bids: the ended ones and the numbers (MESITA-6781).
  "past-bids": { get label() { return word("tabs.label.bids"); }, icon: HandCoinsIcon },
  gifts: { get label() { return word("common.label.gifts"); }, icon: GiftIcon },
  // Card payments and Payouts are two pages (MESITA-4679). Its URL stays
  // /money: the Commerce page owns /payments, and two pages never share a
  // name (MESITA-6275). Stripe card charges only (MESITA-4682, Pato: "just
  // mention the Stripe Payments events"); cash and credit are on Visits.
  money: { get label() { return word("common.label.cardPayments"); }, icon: CreditCardIcon },
  payouts: { get label() { return word("tabs.label.payouts"); }, icon: BankIcon },
  customers: { get label() { return word("common.label.customers"); }, icon: UsersThreeIcon },
  profile: { get label() { return word("tabs.label.profile"); }, icon: StorefrontIcon },
  premier: { get label() { return word("tabs.label.premier"); }, icon: MegaphoneIcon },
  // Commerce (Pato, MESITA-7111: "Rename to Commerce"; its address and code
  // keep the name payments). Was Payments (MESITA-6275, Pato 2026-12-06: "Merge Offers and Credit into one
  // page called Payments"): Stripe, the Commerce account and its lines, and the
  // offers. Was Offers (MESITA-4530); /payments is where Stripe returns.
  payments: { get label() { return word("common.label.commerce"); }, icon: CurrencyDollarIcon },
  general: { get label() { return word("tabs.label.general"); }, icon: GearIcon },
  reservations: { get label() { return word("tabs.label.reservations"); }, icon: CalendarCheckIcon },
  settings: { get label() { return word("tabs.label.settings"); }, icon: SlidersHorizontalIcon },
  admin: { get label() { return word("tabs.label.admin"); }, icon: ShieldCheckIcon },
};
