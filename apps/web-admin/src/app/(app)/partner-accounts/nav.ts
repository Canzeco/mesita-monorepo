import { HandshakeIcon } from "@phosphor-icons/react/dist/ssr";

// Objects › Partners (Partner Accounts until MESITA-8177; MESITA-8171, Pato, 2026-12-30: "they are no
// longer commerce accounts, they are Partners, Partner Accounts, and those
// have the life cycle"). One page in place of Commerces and Stripes. Acting on
// an account stays on Revisions › Approvals.
export const PARTNER_ACCOUNTS_PARENT = { href: "/partner-accounts", label: "Partners", Icon: HandshakeIcon } as const;
