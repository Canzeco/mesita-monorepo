import { WarningOctagonIcon } from "@phosphor-icons/react/dist/ssr";

// Manage › Money issues (MESITA-5413): stuck or failed payments, fixed from
// here (Retry settle, Refund, Mark resolved), and the nightly money check.
export const MONEY_ISSUES_PARENT = { href: "/money-issues", label: "Money issues", Icon: WarningOctagonIcon } as const;
