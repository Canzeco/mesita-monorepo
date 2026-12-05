// Each place page's name and icon (MESITA-3151: "standardize design across
// pages"). The side menu and the page header read the same entry. The
// page's one line is in the catalogs, `tabs.<tab>` (MESITA-5832), so it reads
// in the owner's language while the name stays English.

import type { Icon } from "@phosphor-icons/react";
import {
  BankIcon,
  CalendarCheckIcon,
  GaugeIcon,
  CreditCardIcon,
  ListChecksIcon,
  DotsThreeCircleIcon,
  EyeIcon,
  GearIcon,
  ReceiptIcon,
  SlidersHorizontalIcon,
  GiftIcon,
  MegaphoneIcon,
  ShieldCheckIcon,
  StorefrontIcon,
  TagIcon,
  TicketIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react/dist/ssr";
import type { PlaceTab } from "@/lib/routes";

// Discounts left with the discount product (MESITA-3299). Monitor is
// Customers · Views · Visits · Vouchers · Gifts · Payouts, plain
// linked lists with no charts (MESITA-4538, MESITA-4732). General wears the gear (Pato,
// MESITA-4534: "general icon must be a gear").
export const PLACE_TAB_META: Record<PlaceTab, { label: string; icon: Icon }> = {
  views: { label: "Views", icon: EyeIcon },
  // A receipt, not footprints (Pato, MESITA-4682: "it should express it's
  // financial"): each bill and how it was paid.
  visits: { label: "Visits", icon: ReceiptIcon },
  vouchers: { label: "Vouchers", icon: TicketIcon },
  gifts: { label: "Gifts", icon: GiftIcon },
  // Payments and Payouts are two pages (MESITA-4679, Pato: "Customers, Views,
  // Visits, Vouchers, Gifts, Payments, Payouts"; one page called Stripe since
  // MESITA-4568). Payments' URL stays /money: Offers owns /payments.
  // Stripe card charges only since MESITA-4682 (Pato: "just mention the Stripe
  // Payments events"); cash and credit are on Visits.
  money: { label: "Payments", icon: CreditCardIcon },
  payouts: { label: "Payouts", icon: BankIcon },
  // The Credit page (MESITA-5460): the Credits Agreement and the credit lines,
  // out of Offers. The old ledger page of this name went in MESITA-4555.
  credits: { label: "Credit", icon: GaugeIcon },
  customers: { label: "Customers", icon: UsersThreeIcon },
  profile: { label: "Profile", icon: StorefrontIcon },
  premier: { label: "Premier", icon: MegaphoneIcon },
  // Onboard (MESITA-5597, Genesis A1): the three steps before a place sells
  // credits, in order. Behind the `genesis_onboard` flag.
  onboard: { label: "Onboard", icon: ListChecksIcon },
  // Offers (MESITA-4530, Pato: "rename payment pages to offers"); the URL stays
  // /payments, where Stripe returns.
  payments: { label: "Offers", icon: TagIcon },
  general: { label: "General", icon: GearIcon },
  reservations: { label: "Reservations", icon: CalendarCheckIcon },
  // Every product, current and future (MESITA-3238; was Soon, MESITA-3197). The
  // line is about Mesita, not the page (Pato, MESITA-3237); it leads with "the
  // Shopify for independent restaurants" (Pato, MESITA-3866).
  all: {
    label: "All",
    icon: DotsThreeCircleIcon,
  },
  settings: { label: "Settings", icon: SlidersHorizontalIcon },
  admin: { label: "Admin", icon: ShieldCheckIcon },
};
