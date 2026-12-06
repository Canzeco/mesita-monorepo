import { ShieldWarningIcon } from "@phosphor-icons/react/dist/ssr";

// Manage › Limits (MESITA-6252; Security › Limits since MESITA-5756, was Suspensions since MESITA-4899): every
// limit with its number and hits, and suspension as the strictest limit. The
// route stays /security.
export const SECURITY_PARENT = { href: "/security", label: "Limits", Icon: ShieldWarningIcon } as const;
