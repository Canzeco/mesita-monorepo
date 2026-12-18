import { ReceiptIcon } from "@phosphor-icons/react/dist/ssr";

// Activity › Tickets (MESITA-7412): what happened at every place, a list at a
// time.
export const TICKETS_PARENT = {
  href: "/tickets",
  label: "Tickets",
  Icon: ReceiptIcon,
} as const;

/** One guest's reservations, the link Consumers prints (MESITA-7325). */
export const RESERVATIONS_TAB = "/tickets?tab=reservations";
