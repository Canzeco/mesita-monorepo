import { CurrencyDollarIcon } from "@phosphor-icons/react/dist/ssr";

// Admin › Pricing (MESITA-6873, Pato, 2026-12-13): Offers (MESITA-3918) and
// Pricing (MESITA-6354) merged into one page: every price, the vouchers every
// place sells and the money rules. The rail row reads Pricing (Pato, MESITA-7449);
// sales are on Analysis › Sales, money issues on /issues.
export const PAYMENTS_PARENT = { href: "/payments", label: "Pricing", Icon: CurrencyDollarIcon } as const;
