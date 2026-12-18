import { ScrollIcon } from "@phosphor-icons/react/dist/ssr";

// Logs — Activity section: the feed and enrichment workflow lines, then Sales
// and Refunds as tabs (MESITA-7316). LOGS_PARENT is the Sidebar entry.
export const LOGS_PARENT = {
  href: "/logs",
  label: "Logs",
  Icon: ScrollIcon,
} as const;
