import { ShieldWarningIcon } from "@phosphor-icons/react/dist/ssr";

// Security › Limits (MESITA-5756, was Suspensions since MESITA-4899): every
// limit with its number and hits, and suspension as the strictest limit. The
// route stays /security.
export const SECURITY_PARENT = { href: "/security", label: "Limits", Icon: ShieldWarningIcon } as const;
