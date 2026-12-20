import { CallBellIcon, GlobeIcon, StorefrontIcon, TranslateIcon } from "@phosphor-icons/react/dist/ssr";

// Translation (Pato, 2026-12-18, MESITA-7421): one page per app, one table.
export const TRANSLATION_CONSUMERS = { href: "/translation/consumers", label: "Consumer", Icon: TranslateIcon } as const;
export const TRANSLATION_BUSINESS = { href: "/translation/business", label: "Business", Icon: StorefrontIcon } as const;
export const TRANSLATION_SERVICE = { href: "/translation/service", label: "Service", Icon: CallBellIcon } as const;
// The guest web, mesita.ai (Pato, 2026-12-20, MESITA-7501).
export const TRANSLATION_GUEST = { href: "/translation/guest", label: "Guest", Icon: GlobeIcon } as const;
