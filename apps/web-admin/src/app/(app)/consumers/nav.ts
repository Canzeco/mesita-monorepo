import { UsersIcon } from "@phosphor-icons/react/dist/ssr";

// Manage › Consumers (MESITA-5386, replaces VIP): every guest account, and the
// VIP invitation codes an operator issues. A record of real people.
export const CONSUMERS_PARENT = { href: "/consumers", label: "Consumers", Icon: UsersIcon } as const;
