import { StripeLogoIcon } from "@phosphor-icons/react/dist/ssr";

// Objects › Stripes (MESITA-7756, Pato, 2026-12-23): every place's Stripe
// account. It is the place's, not its Commerce account's, so it has its own
// page beside Commerces.
export const STRIPES_PARENT = { href: "/stripes", label: "Stripes", Icon: StripeLogoIcon } as const;
