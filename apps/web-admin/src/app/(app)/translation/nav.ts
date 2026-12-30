import { CallBellIcon, DeviceMobileIcon, GlobeIcon, LinkIcon, StorefrontIcon, WalletIcon } from "@phosphor-icons/react/dist/ssr";

// Translation (Pato, 2026-12-18, MESITA-7421): one page per app, one table.
// Every app or surface with words has its row here (MESITA-8178); the PR that
// makes a new one adds it.
export const TRANSLATION_CONSUMERS = { href: "/translation/consumers", label: "App", Icon: DeviceMobileIcon } as const;
export const TRANSLATION_BUSINESS = { href: "/translation/business", label: "Business", Icon: StorefrontIcon } as const;
export const TRANSLATION_SERVICE = { href: "/translation/service", label: "Service", Icon: CallBellIcon } as const;
// Mesita Guide, mesita.ai (Pato, 2026-12-20, MESITA-7501).
export const TRANSLATION_GUEST = { href: "/translation/guest", label: "Guide", Icon: GlobeIcon } as const;
// Only the sentences Mesita Wallet says its own way; the rest are on App.
export const TRANSLATION_WALLET = { href: "/translation/wallet", label: "Wallet", Icon: WalletIcon } as const;
// Mesita Go, go.mesita.ai (MESITA-8182).
export const TRANSLATION_GO = { href: "/translation/go", label: "Go", Icon: LinkIcon } as const;
