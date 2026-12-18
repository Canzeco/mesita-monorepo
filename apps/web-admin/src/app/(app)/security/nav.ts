import { DotsThreeCircleIcon } from "@phosphor-icons/react/dist/ssr";

// Settings › Etcetera (MESITA-7371, Pato, 2026-12-18: "create a settings page
// called Etcetera, at the bottom of section, where you put the extra shit").
// The last Settings row; it holds what has no page of its own. Today that is
// the Limits card (it was the Limits page, MESITA-6252). The route stays
// /security.
export const SECURITY_PARENT = { href: "/security", label: "Etcetera", Icon: DotsThreeCircleIcon } as const;
