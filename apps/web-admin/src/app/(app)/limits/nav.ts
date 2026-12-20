import { GaugeIcon } from "@phosphor-icons/react/dist/ssr";

// Settings › Limits (MESITA-7532, Pato, 2026-12-20: "limits and etcetera must
// be separated, limits must be own page"). It was a card on Etcetera.
export const LIMITS_PARENT = { href: "/limits", label: "Limits", Icon: GaugeIcon } as const;
