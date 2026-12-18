import { ShieldWarningIcon } from "@phosphor-icons/react/dist/ssr";

// Settings › Limits (MESITA-6252): every
// limit with its number and hits, and suspension as the strictest limit. The
// route stays /security.
export const SECURITY_PARENT = { href: "/security", label: "Limits", Icon: ShieldWarningIcon } as const;
