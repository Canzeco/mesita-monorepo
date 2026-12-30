// Each place page's name and icon (MESITA-3151: "standardize design across
// pages"). The side menu and the page header read the same entry. The
// page's one line is in the catalogs, `tabs.<tab>` (MESITA-5832), so it reads
// in the owner's language while the name stays English.

import type { Icon } from "@phosphor-icons/react";
import {
  BankIcon,
  CalendarCheckIcon,
  ChartBarIcon,
  CodeIcon,
  CreditCardIcon,
  EyeIcon,
  HeartIcon,
  ReceiptIcon,
  SealCheckIcon,
  FireIcon,
  GearSixIcon,
  GiftIcon,
  GoogleLogoIcon,
  HandCoinsIcon,
  HandshakeIcon,
  MegaphoneIcon,
  ShieldCheckIcon,
  StorefrontIcon,
  TicketIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react/dist/ssr";
import type { PlaceTab } from "@/lib/routes";
import { word } from "@/i18n/word";

/** Activity, the one menu row and page title over MONITOR_TABS (MESITA-7147);
 *  the icon is the Commerce banner's that leads here. */
export const ACTIVITY_META: { label: string; icon: Icon } = { get label() { return word("tabs.label.activity"); }, icon: ChartBarIcon };

// Discounts left with the discount product (MESITA-3299). Activity's pills
// are Customers · Views · Likes · Reservations · Rewards · Vouchers · Bills · Gifts · Payouts, plain
// linked lists with no charts (MESITA-4538, MESITA-4732).
export const PLACE_TAB_META: Record<PlaceTab, { label: string; icon: Icon }> = {
  views: { get label() { return word("common.label.views"); }, icon: EyeIcon },
  // Apart from Views (Pato, MESITA-7262).
  likes: { get label() { return word("tabs.label.likes"); }, icon: HeartIcon },
  // The tables booked through Mesita (Pato, MESITA-7413).
  bookings: { get label() { return word("tabs.label.reservations"); }, icon: CalendarCheckIcon },
  // What happened on the guests' visits cards (MESITA-7750); `rewards` is the menu's page.
  "reward-events": { get label() { return word("tabs.label.rewards"); }, icon: SealCheckIcon },
  // A receipt, not footprints (Pato, MESITA-4682: "it should express it's
  // financial"): each bill and how it was paid.
  bills: { get label() { return word("tabs.label.visits"); }, icon: ReceiptIcon },
  vouchers: { get label() { return word("common.label.vouchers"); }, icon: TicketIcon },
  // Activity's Bids (MESITA-6544): guests offer to pay now for credits; the
  // live ones, the numbers and the ended ones (MESITA-7738). A fire (Pato,
  // 2026-12-19, MESITA-7465: "bids use a fire or something"; it was a hand of coins).
  "past-bids": { get label() { return word("tabs.label.bids"); }, icon: FireIcon },
  // What Mesita paid the place ahead for a Mesita Capital purchase (Pato, MESITA-7762).
  advances: { get label() { return word("advances.label.advances"); }, icon: HandCoinsIcon },
  gifts: { get label() { return word("common.label.gifts"); }, icon: GiftIcon },
  // Card payments and Payouts are two pages (MESITA-4679). Its URL stays
  // /money: the Payments page owns /payments, and two pages never share a
  // name (MESITA-6275). Stripe card charges only (MESITA-4682, Pato: "just
  // mention the Stripe Payments events"); cash and credit are on Bills.
  money: { get label() { return word("common.label.cardPayments"); }, icon: CreditCardIcon },
  payouts: { get label() { return word("tabs.label.payouts"); }, icon: BankIcon },
  customers: { get label() { return word("common.label.customers"); }, icon: UsersThreeIcon },
  profile: { get label() { return word("tabs.label.profile"); }, icon: StorefrontIcon },
  // The guests' visits card (MESITA-7708). Reads Loyalty again (MESITA-8091;
  // Offers for a day, MESITA-8087).
  rewards: { get label() { return word("tabs.label.loyalty"); }, icon: SealCheckIcon },
  premier: { get label() { return word("tabs.label.premier"); }, icon: MegaphoneIcon },
  // Partner (Pato, 2026-12-30, MESITA-8162): everything about accepting
  // prepayments. It read Business, Payments, Commerce and Offers before; the
  // key and the address stay `payments`, where Stripe returns.
  payments: { get label() { return word("tabs.label.partner"); }, icon: HandshakeIcon },
  // The place's own Mesita card (MESITA-7758): not available yet, its page says so.
  card: { get label() { return word("tabs.label.card"); }, icon: CreditCardIcon },
  // Coming soon pages, the same at every place (MESITA-8162).
  google: { get label() { return word("tabs.label.google"); }, icon: GoogleLogoIcon },
  developers: { get label() { return word("tabs.label.developers"); }, icon: CodeIcon },
  // Settings (MESITA-7660): the place's team (MESITA-7554) and, for its
  // owner, Transfer and Remove.
  settings: { get label() { return word("profile.label.settings"); }, icon: GearSixIcon },
  admin: { get label() { return word("tabs.label.admin"); }, icon: ShieldCheckIcon },
};
