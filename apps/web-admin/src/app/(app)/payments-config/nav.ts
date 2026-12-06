import { TagIcon } from "@phosphor-icons/react/dist/ssr";

// Admin › Offers (MESITA-3918): the money and offers configuration, edited
// here: the package, the voucher prices, the money rules and the legal lines.
// Offers since MESITA-4698 (Pato: "Rename Payments to Offers in admin page too"); the URL stays.
export const PAYMENTS_PARENT = { href: "/payments-config", label: "Offers", Icon: TagIcon } as const;
