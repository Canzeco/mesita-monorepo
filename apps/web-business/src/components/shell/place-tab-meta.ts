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
  DotsThreeCircleIcon,
  EyeIcon,
  GearIcon,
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

/** Activity, the one menu row and page title over MONITOR_TABS (MESITA-7147);
 *  the icon is the Commerce banner's that leads here. */
export const ACTIVITY_META: { label: string; icon: Icon } = { label: "Activity", icon: ChartBarIcon };

// Discounts left with the discount product (MESITA-3299). Activity's pills
// are Customers · Views · Visits · Vouchers · Gifts · Payouts, plain
// linked lists with no charts (MESITA-4538, MESITA-4732). General wears the gear (Pato,
// MESITA-4534: "general icon must be a gear").
export const PLACE_TAB_META: Record<PlaceTab, { label: string; icon: Icon }> = {
  views: { label: "Views", icon: EyeIcon },
  // A receipt, not footprints (Pato, MESITA-4682: "it should express it's
  // financial"): each bill and how it was paid.
  visits: { label: "Visits", icon: ReceiptIcon },
  vouchers: { label: "Vouchers", icon: TicketIcon },
  // Bids (MESITA-6544): guests offer to pay now for credits; a hand of coins.
  bids: { label: "Bids", icon: HandCoinsIcon },
  // Activity's Bids: the ended ones and the numbers (MESITA-6781).
  "past-bids": { label: "Bids", icon: HandCoinsIcon },
  gifts: { label: "Gifts", icon: GiftIcon },
  // Card payments and Payouts are two pages (MESITA-4679). Its URL stays
  // /money: the Commerce page owns /payments, and two pages never share a
  // name (MESITA-6275). Stripe card charges only (MESITA-4682, Pato: "just
  // mention the Stripe Payments events"); cash and credit are on Visits.
  money: { label: "Card payments", icon: CreditCardIcon },
  payouts: { label: "Payouts", icon: BankIcon },
  customers: { label: "Customers", icon: UsersThreeIcon },
  profile: { label: "Profile", icon: StorefrontIcon },
  premier: { label: "Premier", icon: MegaphoneIcon },
  // Commerce (Pato, MESITA-7111: "Rename to Commerce"; its address and code
  // keep the name payments). Was Payments (MESITA-6275, Pato 2026-12-06: "Merge Offers and Credit into one
  // page called Payments"): Stripe, the Credit Account and its lines, and the
  // offers. Was Offers (MESITA-4530); /payments is where Stripe returns.
  payments: { label: "Commerce", icon: CurrencyDollarIcon },
  general: { label: "General", icon: GearIcon },
  reservations: { label: "Reservations", icon: CalendarCheckIcon },
  // Every product, current and future (MESITA-3238). The
  // line is about Mesita, not the page (Pato, MESITA-3237); it leads with "the
  // Shopify for independent restaurants" (Pato, MESITA-3866).
  all: {
    label: "All",
    icon: DotsThreeCircleIcon,
  },
  settings: { label: "Settings", icon: SlidersHorizontalIcon },
  admin: { label: "Admin", icon: ShieldCheckIcon },
};
