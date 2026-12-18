import { BellIcon } from "@phosphor-icons/react/dist/ssr";

// Settings › Notifications (MESITA-5728; Genesis L3 and M, point 36): one switch
// per event type deciding whether it sends a push. NOTIFICATIONS_PARENT is the
// Sidebar entry.
export const NOTIFICATIONS_PARENT = { href: "/notifications", label: "Notifications", Icon: BellIcon } as const;
