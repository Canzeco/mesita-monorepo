import { CurrencyDollarIcon } from "@phosphor-icons/react/dist/ssr";

// Admin › Prices (MESITA-6873, Pato, 2026-12-13): Offers (MESITA-3918) and
// Pricing (MESITA-6354) merged into one page: every price, the vouchers every
// place sells and the money rules. The rail row reads Prices (MESITA-7316);
// sales are on Analysis › Sales, money issues on Revisions › Issues.
export const PAYMENTS_PARENT = { href: "/payments", label: "Prices", Icon: CurrencyDollarIcon } as const;
